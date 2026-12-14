/** 统一 Agent Harness 主循环：模型规划 → 领域核心工具收敛 + 隔离子智能体 → 原生 tool_calls → Hooks 验真 → 五层压缩 */
import type { AgentEvent, ArtifactRef, TaskStatus } from '../../../packages/sdk/src/index.ts';
import { planWithModel } from './planner-model.ts';
import { FailureBreaker } from './compaction.ts';
import { runStopHook } from './hooks.ts';
import { capabilityFor, runStepTurns, verifyProduced } from './loop-step.ts';
import type { Checkpoint, CheckpointStore } from './checkpoint.ts';
import type { EventBus } from './events.ts';
import type { ApprovalGate } from '../policy/approval.ts';
import type { Sandbox } from '../policy/sandbox.ts';
import type { ToolRegistry } from '../tools/registry.ts';
import type { ModelRouter } from '../models/router.ts';
import type { ModelMessage } from '../models/provider.ts';
import { AgentModelError } from '../models/errors.ts';
import type { RuntimePlanStep, TaskInput, ToolContext } from './types.ts';
import { assignmentOf, dispatchTeam, teamView, teamWanted } from './subagents.ts';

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

const TOKEN_LIMIT = 400_000;

export async function runTask(deps: LoopDeps): Promise<LoopOutcome> {
  const { taskId, input, events } = deps;
  const artifacts: ArtifactRef[] = [];
  const produced: Array<{ artifact: ArtifactRef; path?: string }> = [];
  // 会话前文：有值就是「接着上一轮说」，模型看到的是原生多轮消息链，而不是被拼进提示词的一段文字
  const parentHistory: ModelMessage[] = (input.history ?? []).map((turn) => ({ role: turn.role, content: turn.content }));
  const breaker = new FailureBreaker(3);
  let tokens = 0;

  const emit = (event: AgentEvent): void => { events.emit(taskId, event); };
  const toolCtx: ToolContext = {
    taskId,
    workspace: deps.sandbox.paths,
    sandbox: deps.sandbox,
    platform: input.platform,
    user: input.user,
    kbBaseIds: input.kbBaseIds,
    sessionApprovals: new Set<string>(),
    unlockedTools: new Set<string>(),
  };
  const failed = (err: AgentModelError): LoopOutcome => {
    emit({ type: 'task.failed', taskId, code: err.code, message: err.message, retriable: err.retriable });
    deps.onStatus('failed', artifacts);
    return { status: 'failed', artifacts, summary: err.hint ? err.message + '｜' + err.hint : err.message, revisions: [] };
  };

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
    return failed(err instanceof AgentModelError ? err : new AgentModelError('model_error', err instanceof Error ? err.message : String(err), '', true));
  }
  emit({ type: 'task.started', taskId, platform: input.platform, plan: steps });

  const team = teamWanted(input.multiAgent, steps.length) ? dispatchTeam(steps) : [];
  if (team.length) {
    emit({
      type: 'subagent.plan',
      taskId,
      team: teamView(team),
      assignments: team.map(({ stepId, stepTitle, agentId, agentName, role }) => ({ stepId, stepTitle, agentId, agentName, role })),
    });
  }

  if (input.planApprovalRequired) {
    const asked = await deps.gate.ask({ taskId, level: 'L2', action: 'plan.approve', preview: steps.map((s) => s.title).join(' → ') });
    if (asked.decision === 'reject') {
      const message = '计划未获批准，任务已终止';
      emit({ type: 'task.failed', taskId, code: 'plan_rejected', message, retriable: false });
      deps.onStatus('failed', artifacts);
      return { status: 'failed', artifacts, summary: message, revisions: [] };
    }
  }

  const saved: Checkpoint | undefined = deps.checkpoints.load(taskId);
  const startAt = saved?.cursor ?? 0;
  const total = Math.min(input.maxSteps ?? steps.length, steps.length);

  for (let i = startAt; i < total; i += 1) {
    if (deps.isCancelled()) {
      const message = '用户已取消任务';
      emit({ type: 'task.failed', taskId, code: 'cancelled', message, retriable: true });
      deps.onStatus('cancelled', artifacts);
      return { status: 'cancelled', artifacts, summary: message, revisions: [] };
    }
    const step = steps[i];
    if (!step) continue;
    step.status = 'doing';
    emit({ type: 'plan.updated', taskId, steps });
    emit({ type: 'thinking.hint', taskId, stage: step.title });
    deps.checkpoints.save({ taskId, status: 'running', input, steps, cursor: i, artifacts: artifacts.map((a) => a.id), updatedAt: Date.now() });

    const member = assignmentOf(team, step.id);
    const stepArtifacts: string[] = [];
    if (member) {
      emit({ type: 'subagent.start', taskId, agentId: member.agentId, agentName: member.agentName, role: member.role, stepId: step.id, stepTitle: step.title, tools: member.tools });
    }
    const capability = member ? member.capability : capabilityFor(step.kind);
    const provider = deps.router.pick(capability);
    if (!provider) {
      return failed(new AgentModelError('model_required', '任务进行到第 ' + (i + 1) + ' 步时已无可用模型', '检查模型配置与模型服务状态后重试', true));
    }

    const stepHistory: ModelMessage[] = member
      ? parentHistory.filter((m) => m.role !== 'tool').slice(-4)
      : parentHistory;

    const outcome = await runStepTurns({
      taskId, input, tools: deps.tools, gate: deps.gate, memory: deps.memory,
      step, stepIndex: i, provider, capability, member,
      history: stepHistory, toolCtx, artifacts, produced, stepArtifacts, breaker, emit,
    });
    tokens += outcome.tokens;
    if (tokens > TOKEN_LIMIT) emit({ type: 'budget.warning', taskId, used: tokens, limit: TOKEN_LIMIT });
    if (outcome.error) return failed(outcome.error);

    if (member) {
      const digest = stepArtifacts.length ? '交付产物：' + stepArtifacts.join('、') : '完成步骤：' + step.title;
      parentHistory.push({ role: 'assistant', content: '[' + member.agentName + '] ' + digest });
      emit({
        type: 'subagent.done', taskId, agentId: member.agentId, agentName: member.agentName,
        stepId: step.id, status: 'ok', digest, artifacts: stepArtifacts,
      });
    }
    step.status = 'done';
    emit({ type: 'plan.updated', taskId, steps });
    deps.checkpoints.save({ taskId, status: 'running', input, steps, cursor: i + 1, artifacts: artifacts.map((a) => a.id), updatedAt: Date.now() });
  }

  const revisions = verifyProduced(produced, taskId, emit);
  const stopVerdict = runStopHook(artifacts);
  const status: TaskStatus = !stopVerdict.ok || revisions.length ? 'needs_revision' : 'completed';
  const teamNote = team.length ? '｜' + teamView(team).length + ' 个子智能体协作（' + teamView(team).map((m) => m.agentName).join('、') + '）' : '';
  const summary = artifacts.length
    ? '已完成 ' + artifacts.length + ' 个产物：' + artifacts.map((a) => a.title).join('、') + (revisions.length ? '（' + revisions.length + ' 项待修订）' : '') + teamNote
    : '已完成任务分析与回答' + teamNote;
  emit({ type: 'task.completed', taskId, summary, artifacts });
  deps.onStatus(status, artifacts);
  deps.checkpoints.save({ taskId, status, input, steps, cursor: total, artifacts: artifacts.map((a) => a.id), updatedAt: Date.now() });
  return { status, artifacts, summary, revisions };
}
