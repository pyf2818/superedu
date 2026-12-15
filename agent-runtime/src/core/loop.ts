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
import type { RuntimePlanStep, TaskInput } from './types.ts';
import { newRunState, type RunStateStore } from './run-state.ts';
import { executeSteps, finalize, resumeTask } from './execute.ts';
import { dispatchTeam, teamView, teamWanted } from './subagents.ts';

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
  onStatus: (status: TaskStatus, artifacts?: ArtifactRef[]) => void;
}

export interface LoopOutcome { status: TaskStatus; artifacts: ArtifactRef[]; summary: string; revisions: string[] }

export async function runTask(deps: LoopDeps, runs: RunStateStore): Promise<LoopOutcome> {
  const { taskId, input, events } = deps;
  const emit = (event: AgentEvent): void => { events.emit(taskId, event); };

  deps.onStatus('running');
  emit({ type: 'thinking.hint', taskId, stage: '规划任务步骤' });
  let steps: RuntimePlanStep[];
  try {
    steps = (await planWithModel({
      provider: deps.router.pick('reasoning.long'),
      capability: 'reasoning.long',
      input,
      maxSteps: input.maxSteps,
    })).steps;
  } catch (err) {
    const error = err instanceof AgentModelError ? err : new AgentModelError('model_error', err instanceof Error ? err.message : String(err), '', true);
    emit({ type: 'task.failed', taskId, code: error.code, message: error.message, retriable: error.retriable });
    deps.onStatus('failed', []);
    return { status: 'failed', artifacts: [], summary: error.message, revisions: [] };
  }
  emit({ type: 'task.started', taskId, platform: input.platform, plan: steps });

  const state = newRunState(deps, input, steps);
  state.team = teamWanted(input.multiAgent, steps.length) ? dispatchTeam(steps) : [];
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

  deps.onStatus('running');
  emit({ type: 'thinking.hint', taskId, stage: '规划追问步骤' });
  let planned: RuntimePlanStep[];
  try {
    planned = (await planWithModel({
      provider: deps.router.pick('reasoning.long'),
      capability: 'reasoning.long',
      input: followUpInput,
      maxSteps: input.maxSteps,
      history: state.parentHistory,
      followUp: text,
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
