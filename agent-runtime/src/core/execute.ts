/**
 * 步骤执行与收尾：把「执行计划里的每一步」「产物验真」「检查点落盘」放在一处。
 * 从 loop.ts 拆出来是因为这一段自成一体，拆开后 loop.ts 只剩编排，读起来更清楚。
 */
import type { AgentEvent, TaskStatus } from '../../../packages/sdk/src/index.ts';
import { runStopHook } from './hooks.ts';
import { capabilityFor, runStepTurns, verifyProduced } from './loop-step.ts';
import type { Checkpoint } from './checkpoint.ts';
import type { RunState, RunStateStore } from './run-state.ts';
import { rebuildRunState } from './resume.ts';
import { AgentModelError } from '../models/errors.ts';
import { assignmentOf, teamView } from './subagents.ts';
import type { LoopDeps, LoopOutcome } from './loop.ts';
import type { TaskInput } from './types.ts';
import { collectEvidence } from './evidence.ts';

/** 检查点快照：一次落盘要带上恢复所需的全部信息（产物、已产出文件、对话历史） */
export function checkpointOf(taskId: string, input: TaskInput, state: RunState, status: string): Checkpoint {
  return {
    taskId,
    status,
    input,
    steps: state.steps,
    cursor: state.cursor,
    artifacts: state.artifacts,
    produced: state.produced,
    history: state.parentHistory,
    updatedAt: Date.now(),
  };
}

/** 执行计划里的步骤：从 cursor 开始，逐步推进并落检查点；中途失败/取消立即收口 */
export async function executeSteps(deps: LoopDeps, state: RunState): Promise<LoopOutcome | null> {
  const { taskId, input, events } = deps;
  const { steps, artifacts, produced, toolCtx, breaker, team, parentHistory } = state;
  const emit = (event: AgentEvent): void => { events.emit(taskId, event); };
  const failed = (err: AgentModelError): LoopOutcome => {
    emit({ type: 'task.failed', taskId, code: err.code, message: err.message, retriable: err.retriable });
    deps.onStatus('failed', artifacts);
    return { status: 'failed', artifacts, summary: err.hint ? err.message + '｜' + err.hint : err.message, revisions: [] };
  };
  const total = steps.length;
  // 开局按原话在已选知识库里自动取证：模型不用等「想起来」调 kb.search，界面也先亮出依据
  await collectEvidence(state.input, toolCtx, emit);

  for (let i = state.cursor; i < total; i += 1) {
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
    deps.checkpoints.save(checkpointOf(taskId, input, state, 'running'));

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

    const stepHistory = member
      ? parentHistory.filter((m) => m.role !== 'tool').slice(-4)
      : parentHistory;

    const outcome = await runStepTurns({
      taskId, input, tools: deps.tools, gate: deps.gate, memory: deps.memory,
      step, stepIndex: i, provider, capability, member,
      history: stepHistory, toolCtx, artifacts, produced, stepArtifacts, breaker, emit,
    });
    state.tokens += outcome.tokens;
    if (state.tokens > TOKEN_LIMIT) emit({ type: 'budget.warning', taskId, used: state.tokens, limit: TOKEN_LIMIT });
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
    // 游标先推进再落盘：断点里记的是「下一步该从哪儿开始」，不是刚做完的那一步
    state.cursor = i + 1;
    deps.checkpoints.save(checkpointOf(taskId, input, state, 'running'));
  }
  state.cursor = total;
  return null;
}

/**
 * 产物标题摘要：多智能体常给出同名产物（同名课件/教案各若干份），
 * 直接把标题铺开会变成「A、A、A…」的流水账——同名合并成「A（3 份）」。
 */
function titleDigest(titles: string[]): string {
  const counts = new Map<string, number>();
  for (const title of titles) counts.set(title, (counts.get(title) ?? 0) + 1);
  return [...counts.entries()].map(([title, n]) => (n > 1 ? title + '（' + n + ' 份）' : title)).join('｜');
}

/** 收尾：产物验真 + Stop 门禁 + 落检查点 */
export function finalize(deps: LoopDeps, state: RunState): LoopOutcome {
  const { taskId, input, events } = deps;
  const { artifacts, produced, team } = state;
  const emit = (event: AgentEvent): void => { events.emit(taskId, event); };
  const revisions = verifyProduced(produced, taskId, emit);
  const stopVerdict = runStopHook(artifacts);
  const status: TaskStatus = !stopVerdict.ok || revisions.length ? 'needs_revision' : 'completed';
  const teamNote = team.length ? '｜' + teamView(team).length + ' 个子智能体协作（' + teamView(team).map((m) => m.agentName).join('、') + '）' : '';
  const summary = artifacts.length
    ? '已完成 ' + artifacts.length + ' 个产物：' + titleDigest(artifacts.map((a) => a.title)) + (revisions.length ? '（' + revisions.length + ' 项待修订）' : '') + teamNote
    : '已完成任务分析与回答' + teamNote;
  emit({ type: 'task.completed', taskId, summary, artifacts, status });
  deps.onStatus(status, artifacts);
  deps.checkpoints.save(checkpointOf(taskId, input, state, status));
  return { status, artifacts, summary, revisions };
}

/**
 * 从检查点恢复长任务：还原状态后接着上次的游标往下跑。
 * 服务重启后内存状态没了，但检查点还在——这一步就是把它接回来。
 */
export async function resumeTask(deps: LoopDeps, runs: RunStateStore, checkpoint: Checkpoint): Promise<LoopOutcome> {
  const { taskId, events } = deps;
  const emit = (event: AgentEvent): void => { events.emit(taskId, event); };
  const state = rebuildRunState(deps, checkpoint, deps.sandbox);
  runs.set(taskId, state);
  deps.onStatus('running', state.artifacts);
  emit({ type: 'task.resumed', taskId, reason: '从第 ' + state.cursor + ' 步继续（共 ' + state.steps.length + ' 步）' });
  const aborted = await executeSteps(deps, state);
  if (aborted) return aborted;
  return finalize(deps, state);
}

const TOKEN_LIMIT = 400_000;
