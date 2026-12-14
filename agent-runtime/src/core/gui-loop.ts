/**
 * 单步决策循环（G2）：模型每轮只看「当前观察 + 目标 + 历史」，只决定一个动作，做完再看。
 *
 * 与「一次生成整份计划」的区别：页面会变、会弹提示、字段会校验失败，
 * 只有一步步看结果再决定才走得下去。这里把缰绳写死：
 *  - 步数预算（默认 6，最多 12）：防死循环；
 *  - 重复动作检测：同一动作连做两遍直接收束（模型卡住时最常见的形态）；
 *  - 连续失败上限：错误不吞，3 次连续失败就停并如实报告；
 *  - 审批不可绕过：L3 动作必须经 approve() 放行，没有审批函数就当拒绝。
 *
 * 本模块不认识浏览器：观察与执行都通过 GuiDriver 注入，便于用夹具与假驱动做确定性测试。
 */
import { actionSignature, specOf, validateAction, type GuiAction } from '../tools/gui/action-space.ts';

export interface GuiObservation {
  text: string;
  generation: number;
}

export interface GuiActResult {
  ok: boolean;
  digest: string;
  error?: string;
}

export interface GuiDriver {
  observe(): Promise<GuiObservation>;
  act(action: GuiAction): Promise<GuiActResult>;
}

export type DecideInput = { goal: string; observation: string; step: number; budget: number; history: string[] };
export type GuiDecide = (input: DecideInput) => Promise<unknown>;

export type GuiEvent =
  | { type: 'gui.step'; step: number; action: GuiAction; status: 'ok' | 'error' | 'denied'; digest: string }
  | { type: 'gui.approval'; step: number; action: GuiAction; approved: boolean }
  | { type: 'gui.repeat'; step: number; action: GuiAction }
  | { type: 'gui.finish'; step: number; status: GuiStatus; summary: string };

export type GuiStatus = 'completed' | 'budget_exhausted' | 'repeated' | 'denied' | 'failed' | 'invalid_action';

export interface GuiLoopOptions {
  goal: string;
  driver: GuiDriver;
  decide: GuiDecide;
  approve?: (action: GuiAction) => Promise<boolean>;
  budget?: number;
  maxConsecutiveErrors?: number;
  onEvent?: (event: GuiEvent) => void;
}

export interface GuiOutcome {
  status: GuiStatus;
  steps: number;
  history: string[];
  summary: string;
}

const DEFAULT_BUDGET = 6;
const MAX_BUDGET = 12;
const DEFAULT_MAX_ERRORS = 3;

export async function runGuiLoop(opts: GuiLoopOptions): Promise<GuiOutcome> {
  const budget = Math.min(Math.max(opts.budget ?? DEFAULT_BUDGET, 1), MAX_BUDGET);
  const maxErrors = opts.maxConsecutiveErrors ?? DEFAULT_MAX_ERRORS;
  const history: string[] = [];
  const emit = (event: GuiEvent): void => opts.onEvent?.(event);
  let previousSignature = '';
  let consecutiveErrors = 0;
  let step = 0;

  const finish = (status: GuiStatus, summary: string): GuiOutcome => {
    emit({ type: 'gui.finish', step, status, summary });
    return { status, steps: step, history, summary };
  };

  while (step < budget) {
    step += 1;
    let observation: GuiObservation;
    try {
      observation = await opts.driver.observe();
    } catch (err) {
      // 观察失败不猜页面内容：直接停，把原因交回给上层
      return finish('failed', '观察失败：' + (err instanceof Error ? err.message : String(err)));
    }

    let raw: unknown;
    try {
      raw = await opts.decide({ goal: opts.goal, observation: observation.text, step, budget, history: [...history] });
    } catch (err) {
      return finish('failed', '模型决策失败：' + (err instanceof Error ? err.message : String(err)));
    }

    const verdict = validateAction(raw);
    if (!verdict.ok) {
      // 动作不合法不算「模型卡住」，但也不许无限重试：记一条历史后继续，预算兜底
      history.push('第 ' + step + ' 步动作不合法：' + verdict.error);
      consecutiveErrors += 1;
      if (consecutiveErrors >= maxErrors) return finish('invalid_action', '连续 ' + consecutiveErrors + ' 次动作不合法：' + verdict.error);
      continue;
    }
    const action = verdict.action;

    if (action.name === 'finish') {
      history.push('第 ' + step + ' 步：finish（' + (action.reason ?? '目标达成') + '）');
      return finish('completed', action.reason ?? '目标达成');
    }

    if (action.name === 'ask_human') {
      history.push('第 ' + step + ' 步：ask_human（' + (action.reason ?? '需要人工确认') + '）');
      return finish('denied', '需要人工介入：' + (action.reason ?? '未说明原因'));
    }

    const signature = actionSignature(action);
    if (signature === previousSignature) {
      emit({ type: 'gui.repeat', step, action });
      return finish('repeated', '连续两次相同的动作（' + action.name + '），判定为卡住并停止');
    }
    previousSignature = signature;

    const spec = specOf(action.name);
    if (spec?.requiresApproval) {
      const approved = opts.approve ? await opts.approve(action) : false;
      emit({ type: 'gui.approval', step, action, approved });
      if (!approved) {
        emit({ type: 'gui.step', step, action, status: 'denied', digest: '等待人工确认，未执行' });
        history.push('第 ' + step + ' 步：' + action.name + ' 被拦截（需要人工确认）');
        return finish('denied', '高风险动作 ' + action.name + ' 未获人工确认，已停止');
      }
    }

    const result = await opts.driver.act(action);
    emit({ type: 'gui.step', step, action, status: result.ok ? 'ok' : 'error', digest: result.digest });
    history.push('第 ' + step + ' 步：' + action.name + (action.uid ? ' ' + action.uid : '') + ' → ' + result.digest);
    if (result.ok) {
      consecutiveErrors = 0;
    } else {
      consecutiveErrors += 1;
      if (consecutiveErrors >= maxErrors) {
        return finish('failed', '连续 ' + consecutiveErrors + ' 次执行失败：' + (result.error ?? result.digest));
      }
    }
  }

  return finish('budget_exhausted', '步数预算 ' + budget + ' 用完仍未达成目标，已停止（不继续硬试）');
}