/** 统一 Agent Harness 主循环：模型规划 → 领域核心工具收敛 + 隔离子智能体 → 原生 tool_calls → Hooks 验真 → 五层压缩
 *
 * 本文件只管编排：规划、续跑、恢复。
 * 步骤怎么执行、产物怎么验真、检查点怎么落盘，都在 core/execute.ts。
 */
import type { AgentEvent, ArtifactRef, TaskStatus } from '../../../packages/sdk/src/index.ts';
import { planWithModel } from './planner-model.ts';
import type { Checkpoint, CheckpointStore } from './checkpoint.ts';
import type { EventBus } from './events.ts';
import type { ApprovalGate } from '../policy/approval.ts';
import type { Sandbox } from '../policy/sandbox.ts';
import type { ToolRegistry } from '../tools/registry.ts';
import type { ModelRouter } from '../models/router.ts';
import { AgentModelError } from '../models/errors.ts';
import type { RuntimePlanStep, TaskInput, ToolContext } from './types.ts';
import { newRunState, type RunStateStore } from './run-state.ts';
import { executeSteps, finalize, resumeTask } from './execute.ts';
import { dispatchTeam, teamView, teamWanted } from './subagents.ts';
import { isDirectQuestion, isLightGreeting } from './greeting.ts';
import { platformBrief } from './context.ts';
import { collectEvidence } from './evidence.ts';

export interface LoopDeps {
  taskId: string;
  input: TaskInput;
  events: EventBus;
  checkpoints: CheckpointStore;
  tools: ToolRegistry;
  gate: ApprovalGate;
  router: ModelRouter;
  sandbox: Sandbox;
  memory: string;
  isCancelled: () => boolean;
  /** 用户自定义专家（按账号读取）：分派团队时与内置成员合并 */
  experts?: ToolContext['customExperts'];
  onStatus: (status: TaskStatus, artifacts?: ArtifactRef[]) => void;
}

export interface LoopOutcome { status: TaskStatus; artifacts: ArtifactRef[]; summary: string; revisions: string[] }

export async function runTask(deps: LoopDeps, runs: RunStateStore): Promise<LoopOutcome> {
  const { taskId, input, events } = deps;
  const emit = (event: AgentEvent): void => { events.emit(taskId, event); };

  deps.onStatus('running');

  // 简单问候／概念疑问：不规划、不挂工具、不派团队，单轮直答即可。
  // study 平台例外：助学「求讲解」按产品设计要产出可视化讲解，必须走完整流程（评测 ng-04 把关）
  if (isLightGreeting(input.prompt)) return answerGreeting(deps, runs, 'greeting');
  if (input.platform !== 'study' && isDirectQuestion(input.prompt)) return answerGreeting(deps, runs, 'question');

  emit({ type: 'thinking.hint', taskId, stage: '规划任务步骤' });
  // 规划阶段模型可能在生成完整 JSON 前耗很久：节流转发少量进度摘要，让用户看到「正在写计划」而不是空白等待。
  // 不把每个 token 都发成事件（会让前端 events 数组暴涨、filter 变慢），最多 4 条、每 300ms 一条。
  let planPreview = '';
  let lastHintAt = 0;
  let hintCount = 0;
  const onPlanDelta = (text: string): void => {
    planPreview = (planPreview + text).replace(/\s+/g, ' ').slice(0, 60);
    const now = Date.now();
    if (hintCount < 4 && now - lastHintAt >= 300 && planPreview.length >= 8) {
      lastHintAt = now;
      hintCount += 1;
      emit({ type: 'thinking.hint', taskId, stage: '规划中：' + planPreview + '…' });
    }
  };
  let steps: RuntimePlanStep[];
  try {
    steps = (await planWithModel({
      provider: deps.router.pick('reasoning.long'),
      capability: 'reasoning.long',
      input,
      maxSteps: input.maxSteps,
      onDelta: onPlanDelta,
    })).steps;
  } catch (err) {
    const error = err instanceof AgentModelError ? err : new AgentModelError('model_error', err instanceof Error ? err.message : String(err), '', true);
    emit({ type: 'task.failed', taskId, code: error.code, message: error.message, retriable: error.retriable });
    deps.onStatus('failed', []);
    return { status: 'failed', artifacts: [], summary: error.message, revisions: [] };
  }
  emit({ type: 'task.started', taskId, platform: input.platform, plan: steps });

  const state = newRunState(deps, input, steps);
  state.team = teamWanted(input.multiAgent, steps.length) ? dispatchTeam(steps, input.platform, state.toolCtx.customExperts) : [];
  if (state.team.length) {
    emit({
      type: 'subagent.plan',
      taskId,
      team: teamView(state.team),
      assignments: state.team.map(({ stepId, stepTitle, agentId, agentName, role }) => ({ stepId, stepTitle, agentId, agentName, role })),
    });
  }

  if (input.planApprovalRequired) {
    const asked = await deps.gate.ask({ taskId, level: 'L2', action: 'plan.approve', preview: steps.map((s) => s.title).join(' → ') });
    if (asked.decision === 'reject') {
      const message = '计划未获批准，任务已终止';
      emit({ type: 'task.failed', taskId, code: 'plan_rejected', message, retriable: false });
      deps.onStatus('failed', []);
      return { status: 'failed', artifacts: [], summary: message, revisions: [] };
    }
  }

  runs.set(taskId, state);
  const saved: Checkpoint | undefined = deps.checkpoints.load(taskId);
  state.cursor = saved?.cursor ?? 0;
  const aborted = await executeSteps(deps, state);
  if (aborted) return aborted;
  return finalize(deps, state);
}

/**
 * 同一任务内继续追问：接着既有计划、既有历史、既有产物往下跑。
 *
 * 与「另起一个任务 + 拼前文」相比的好处：同一个 taskId、同一条事件流、同一份产物清单，
 * 计划视图里也能看到这次追问被规划成了哪几步。
 */
export async function continueTask(deps: LoopDeps, runs: RunStateStore, prompt: string): Promise<LoopOutcome> {
  const { taskId, input, events } = deps;
  const emit = (event: AgentEvent): void => { events.emit(taskId, event); };
  const state = runs.get(taskId);
  if (!state) {
    const message = '任务没有可续跑的状态：可能服务已重启，或任务号不属于当前会话';
    emit({ type: 'task.failed', taskId, code: 'not_found', message, retriable: false });
    deps.onStatus('failed', []);
    return { status: 'failed', artifacts: [], summary: message, revisions: [] };
  }

  const text = prompt.trim();
  if (!text) {
    const message = '追问内容为空';
    emit({ type: 'task.failed', taskId, code: 'empty_prompt', message, retriable: false });
    return { status: 'failed', artifacts: state.artifacts, summary: message, revisions: [] };
  }

  // 用户这句话进对话历史：后面每一步都能看到「他上一句问了什么」
  state.parentHistory.push({ role: 'user', content: text });
  const followUpInput: TaskInput = { ...input, prompt: text };
  state.input = followUpInput;

  // 追问也可能是寒暄／问 Agent 本身／概念疑问：同样单轮直答，不重新规划、不挂工具、不派团队
  if (isLightGreeting(text)) return answerLight(deps, state, text, 'greeting');
  if (input.platform !== 'study' && isDirectQuestion(text)) return answerLight(deps, state, text, 'question');

  deps.onStatus('running');
  emit({ type: 'thinking.hint', taskId, stage: '规划追问步骤' });
  let planPreview = '';
  let lastHintAt = 0;
  let hintCount = 0;
  const onFollowUpDelta = (text: string): void => {
    planPreview = (planPreview + text).replace(/\s+/g, ' ').slice(0, 60);
    const now = Date.now();
    if (hintCount < 8 && now - lastHintAt >= 300 && planPreview.length >= 8) {
      lastHintAt = now;
      hintCount += 1;
      emit({ type: 'thinking.hint', taskId, stage: '规划追问中：' + planPreview + '…' });
    }
  };
  let planned: RuntimePlanStep[];
  try {
    planned = (await planWithModel({
      provider: deps.router.pick('reasoning.long'),
      capability: 'reasoning.long',
      input: followUpInput,
      maxSteps: input.maxSteps,
      history: state.parentHistory,
      followUp: text,
      onDelta: onFollowUpDelta,
    })).steps;
  } catch (err) {
    const error = err instanceof AgentModelError ? err : new AgentModelError('model_error', err instanceof Error ? err.message : String(err), '', true);
    emit({ type: 'task.failed', taskId, code: error.code, message: error.message, retriable: error.retriable });
    deps.onStatus('failed', state.artifacts);
    return { status: 'failed', artifacts: state.artifacts, summary: error.message, revisions: [] };
  }

  // 新步骤接在旧计划后面：计划视图里能看到「这一轮又被规划成了哪几步」
  const offset = state.steps.length;
  const appended = planned.map((step, i) => ({
    ...step,
    id: 's' + (offset + i + 1),
    status: i === 0 ? 'doing' as const : 'todo' as const,
  }));
  state.steps = state.steps.concat(appended);
  emit({ type: 'plan.updated', taskId, steps: state.steps });

  const aborted = await executeSteps(deps, state);
  if (aborted) return aborted;
  return finalize(deps, state);
}

export { resumeTask };

/** 单轮直答的两种口吻：问候＝一两句寒暄；疑问＝正常回答问题本身 */
type LightKind = 'greeting' | 'question';

/** 每种口吻的系统提示与模型偏好 */
const LIGHT_MODE = {
  greeting: {
    prefer: 'fast.chat',
    maxTokens: 400,
    hint: '用户只是简单问候、寒暄，或在问你本身（身份、能力、来历）：用一两句自然、友好地回应即可；不要列计划、不要调用任何工具、不要假设用户有任务。',
  },
  question: {
    prefer: 'reasoning.long',
    maxTokens: 1200,
    hint: '用户在提问：直接、准确地回答，可举例或分点；不要列执行计划、不要调用工具、不要假设用户要你产出文件。如果回答需要查资料或操作设备，就直说需要什么，不要编造。',
  },
} as const;

/**
 * 单轮直答：一句问候或一个概念疑问只值得一次无工具的模型调用。
 * 仍然走 task.started / token / task.completed 事件与状态流转，前端无需特判。
 */
async function answerGreeting(deps: LoopDeps, runs: RunStateStore, kind: LightKind): Promise<LoopOutcome> {
  const { taskId, input, events } = deps;
  const emit = (event: AgentEvent): void => { events.emit(taskId, event); };
  const steps: RuntimePlanStep[] = [{
    id: 's1',
    title: kind === 'question' ? '直接回答' : '直接回应',
    acceptance: kind === 'question' ? '准确回答问题本身' : '简短自然地回应问候',
    status: 'doing',
    kind: 'reason',
  }];
  emit({ type: 'task.started', taskId, platform: input.platform, plan: steps });
  const state = newRunState(deps, input, steps);
  runs.set(taskId, state);
  return answerLight(deps, state, input.prompt, kind);
}

/**
 * 轻量直答的共用体：无工具、单轮模型调用，答完即收尾。
 * 首问（answerGreeting）与追问（continueTask 里命中寒暄／疑问）都走这里。
 */
async function answerLight(deps: LoopDeps, state: ReturnType<typeof newRunState>, question: string, kind: LightKind): Promise<LoopOutcome> {
  const { taskId, input, events } = deps;
  const emit = (event: AgentEvent): void => { events.emit(taskId, event); };
  const fail = (error: AgentModelError): LoopOutcome => {
    emit({ type: 'task.failed', taskId, code: error.code, message: error.message, retriable: error.retriable });
    deps.onStatus('failed', []);
    return { status: 'failed', artifacts: [], summary: error.message, revisions: [] };
  };
  const mode = LIGHT_MODE[kind];
  const fallback = mode.prefer === 'fast.chat' ? 'reasoning.long' : 'fast.chat';
  const provider = deps.router.pick(mode.prefer) ?? deps.router.pick(fallback);
  if (!provider) return fail(new AgentModelError('model_required', '未配置可用模型，无法回应', '检查模型配置后重试', true));
  const capability = provider.capabilities.includes(mode.prefer) ? mode.prefer : provider.capabilities[0] ?? mode.prefer;

  const evidenceNote = kind === 'question' ? await collectEvidence(state.input, state.toolCtx, emit, question) : '';
  const messages = [
    {
      role: 'system' as const,
      content: [...platformBrief(input.platform), '', mode.hint, ...(evidenceNote ? ['', evidenceNote] : [])].join('\n'),
    },
    ...state.parentHistory,
    { role: 'user' as const, content: question },
  ];
  let answer = '';
  let failure = '';
  for await (const chunk of provider.stream({ capability, messages, tools: [], maxOutputTokens: mode.maxTokens, reasoningEffort: 'low' })) {
    if (chunk.type === 'delta') {
      answer += chunk.text;
      state.tokens += Math.ceil(chunk.text.length / 2);
      emit({ type: 'token', taskId, delta: chunk.text });
    } else if (chunk.type === 'done' && chunk.reason === 'error') {
      failure = chunk.message ?? '模型调用失败';
    }
  }
  if (failure) return fail(new AgentModelError('model_error', '模型调用失败：' + failure, '检查模型服务与密钥后重试', true));
  state.parentHistory.push({ role: 'assistant', content: answer });

  state.steps.forEach((step) => { step.status = 'done'; });
  state.cursor = state.steps.length;
  emit({ type: 'plan.updated', taskId, steps: state.steps });
  return finalize(deps, state);
}
