/**
 * pi 内核（**参考实现，不接主链路**）：把一个任务真正交给「模型逐步决策」的循环跑，而不是先跑一份固定计划。
 *
 * 2026-12-15 起产品只有一条执行路径（core/loop.ts 的计划驱动内核），本文件与其配套的
 * pi-loop.ts / pi-adapter.ts / pi-types.ts 作为「逐步决策语义」的参考实现保留：
 * 其中 `runAgentLoopContinue`（从现有会话继续）的思路已被采纳，
 * 但续跑能力最终落在主内核的 RunState 上（见 core/loop.ts 的 continueTask）。
 *
 * 三件事必须保住，不能因为换了内核就丢：
 *  1. 审批：危险动作先过 ApprovalGate，拒绝就回 block，动作不执行；
 *  2. 事件：内核事件映射到 SDK 的 AgentEvent（token/tool.start/tool.end/artifact.created/citation），前端不用改；
 *  3. 留痕：工具结果与产物照旧进任务日志，产物带 ArtifactRef。
 */
import type { AgentEvent, ArtifactRef, RiskLevel } from '../../../packages/sdk/src/index.ts';
import { describeAction, argsFingerprint, type ApprovalGate } from '../policy/approval.ts';
import { classify, shouldAsk } from '../policy/levels.ts';
import type { ModelRouter } from '../models/router.ts';
import type { ToolRegistry } from '../tools/registry.ts';
import { bridgePiLoop, scopeHint } from './pi-adapter.ts';
import { runPiLoop } from './pi-loop.ts';
import type { PiEvent, PiMessage } from './pi-types.ts';
import type { TaskInput, ToolContext } from './types.ts';
import type { EventBus } from './events.ts';

export interface PiKernelDeps {
  taskId: string;
  input: TaskInput;
  tools: ToolRegistry;
  gate: ApprovalGate;
  router: ModelRouter;
  events: EventBus;
  context: ToolContext;
  /** 给模型的动作面；不传=注册表全部（生产上应显式收窄） */
  toolNames?: string[];
  systemPrompt?: string;
  maxTurns?: number;
  /** 取消判定：每轮动作前问一次，取消后不再执行任何动作（不可逆动作尤其不能漏） */
  isCancelled?: () => boolean;
}

export interface PiKernelOutcome {
  status: 'completed' | 'failed';
  summary: string;
  artifacts: ArtifactRef[];
  messages: PiMessage[];
}

const DEFAULT_MAX_TURNS = 12;

function preview(args: Record<string, unknown>): string {
  const text = JSON.stringify(args);
  return text.length > 160 ? text.slice(0, 160) + '…' : text;
}

export async function runPiTask(deps: PiKernelDeps): Promise<PiKernelOutcome> {
  const { taskId, events, gate, tools } = deps;
  const artifacts: ArtifactRef[] = [];
  const emit = (event: AgentEvent) => events.emit(taskId, event);

  /** 工具执行统一走这里：产物与引用就地登记，避免内核层再认识业务类型 */
  const run = async (name: string, args: Record<string, unknown>) => {
    const result = await tools.run(name, args, deps.context);
    if (result.artifact) {
      artifacts.push(result.artifact);
      emit({ type: 'artifact.created', taskId, artifact: result.artifact });
    }
    if (result.citations?.length) emit({ type: 'citation', taskId, sources: result.citations });
    return result;
  };

  const platformSpecs = tools.specs(deps.input.platform);
  const allowed = deps.toolNames ?? platformSpecs.map((spec) => spec.name);
  const systemPrompt =
    deps.systemPrompt ??
    ['你是教学工作站里的操作 Agent。按用户目标逐步决策：先观察，再决定调用哪个动作，拿到结果再判断下一步。', tools.promptDescriptor(deps.input.platform), scopeHint(deps.context, allowed)].join('\n');

  const capability = 'reasoning.long' as const;
  const provider = deps.router.pick(capability);
  // pi 内核同样不接受替身：没有模型就如实失败，别让内核跑一段空转
  if (!provider) throw new Error('未配置可用模型，pi 内核无法执行');
  const bridge = bridgePiLoop({
    provider,
    capability,
    specs: platformSpecs,
    run,
    toolNames: deps.toolNames,
    maxTurns: deps.maxTurns ?? deps.input.maxSteps ?? DEFAULT_MAX_TURNS,
  });

  const onEvent = (event: PiEvent): void => {
    if (event.type === 'message_update') {
      emit({ type: 'token', taskId, delta: event.delta });
      return;
    }
    if (event.type === 'tool_execution_start') {
      const level = classify(event.toolName, event.args).level as RiskLevel;
      emit({ type: 'tool.start', taskId, tool: event.toolName, argsPreview: preview(event.args), riskLevel: level });
      return;
    }
    if (event.type === 'tool_execution_end') {
      emit({
        type: 'tool.end',
        taskId,
        tool: event.toolName,
        status: event.isError ? 'error' : 'ok',
        resultDigest: event.result,
        latencyMs: event.durationMs ?? 0,
      });
    }
  };

  emit({ type: 'thinking.hint', taskId, stage: 'pi 内核：模型逐步决策' });

  // 拒绝过的动作不再重复询问：模型若执意重试，第二次直接停内核，避免空转烧预算
  const rejected = new Set<string>();
  const stop = new AbortController();
  let blockStreak = 0;
  const refuse = (name: string, reason: string): { block: true; reason: string } => {
    rejectOrStop(name);
    return { block: true, reason };
  };
  const rejectOrStop = (name: string): void => {
    rejected.add(name);
    blockStreak += 1;
    if (blockStreak >= 2) stop.abort();
  };

  const messages = await runPiLoop(
    [{ role: 'user', content: deps.input.prompt, timestamp: Date.now() }],
    { systemPrompt, messages: [], tools: bridge.tools },
    {
      ...bridge,
      // 危险动作必须先拿人工决定；拒绝/只读一律拦下，动作不执行
      beforeToolCall: async (call) => {
        const name = call.toolCall.name;
        if (deps.isCancelled?.()) return refuse(name, '任务已取消，未执行：' + name);
        if (rejected.has(name)) return refuse(name, '该动作此前已被拒绝，不再重复执行：' + name);
        const level = classify(name, call.toolCall.arguments).level as RiskLevel;
        if (!shouldAsk(level, deps.input.execMode ?? 'semi')) return undefined;
        // 会话级放行按（工具名 + 参数指纹）记账：同工具换参数要重新确认
        const argsKey = argsFingerprint(call.toolCall.arguments);
        if (gate.sessionApproved(taskId, name, argsKey)) return undefined;
        const { decision } = await gate.ask({
          taskId,
          level,
          action: describeAction(name, level, call.toolCall.arguments),
          preview: preview(call.toolCall.arguments),
        });
        if (decision === 'approve_session') gate.rememberSession(taskId, name, argsKey);
        if (decision === 'reject' || decision === 'read_only') {
          return refuse(name, '用户' + (decision === 'reject' ? '拒绝' : '要求只读') + '：' + name);
        }
        return undefined;
      },
    },
    onEvent,
    stop.signal,
  );

  const summary = lastText(messages) || (rejected.size ? '动作被拒绝，内核已停止：' + [...rejected].join('、') : '内核已停止，但没有产出可读结论');
  return { status: 'completed', summary, artifacts, messages };
}

/** 取最后一条有内容的 assistant 文本：内核可能以「轮数上限」收尾，也要如实呈现 */
function lastText(messages: PiMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message && message.role === 'assistant' && message.content.trim()) return message.content.trim();
  }
  return '';
}