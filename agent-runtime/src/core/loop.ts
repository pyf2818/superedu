/** 主循环：新增能力只允许以「注册工具」的方式接入，禁止在此文件里写业务分支 */
import type { AgentEvent, ArtifactRef, RiskLevel, TaskStatus } from '../../../packages/sdk/src/index.ts';
import { classify, needsHuman } from '../policy/levels.ts';
import { summarizeVerify, verifyArtifact } from './verifier.ts';
import { planFor } from './planner.ts';
import { buildContext } from './context.ts';
import type { Checkpoint, CheckpointStore } from './checkpoint.ts';
import type { EventBus } from './events.ts';
import type { ApprovalGate } from '../policy/approval.ts';
import type { Sandbox } from '../policy/sandbox.ts';
import type { ToolRegistry } from '../tools/registry.ts';
import type { ToolSpec } from '../tools/types.ts';
import type { ModelRouter } from '../models/router.ts';
import type { Capability, ModelMessage, ModelToolCall } from '../models/provider.ts';
import type { RuntimePlanStep, TaskInput, ToolContext } from './types.ts';
import { runPiTask } from './kernel-pi.ts';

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

const TOKEN_LIMIT = 400000;

function capabilityFor(kind: string): Capability {
  if (kind === 'render') return 'code.generation';
  if (kind === 'search') return 'fast.chat';
  if (kind === 'draft') return 'doc.office';
  return 'reasoning.long';
}

function schemaOf(tool: ToolSpec): string {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const [key, param] of Object.entries(tool.parameters)) {
    properties[key] = { type: param.type, description: param.description };
    if (param.required) required.push(key);
  }
  return JSON.stringify({ type: 'object', properties, required });
}

export async function runTask(deps: LoopDeps): Promise<LoopOutcome> {
  const { taskId, input, events } = deps;
  const steps: RuntimePlanStep[] = planFor(input);
  const artifacts: ArtifactRef[] = [];
  const produced: Array<{ artifact: ArtifactRef; path?: string }> = [];
  const history: ModelMessage[] = [];
  const revisions: string[] = [];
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
  };

  deps.onStatus('running');
  emit({ type: 'task.started', taskId, platform: input.platform, plan: steps });

  if (input.planApprovalRequired) {
    const asked = await deps.gate.ask({ taskId, level: 'L2', action: 'plan.approve', preview: steps.map((s) => s.title).join(' → ') });
    if (asked.decision === 'reject') {
      const message = '计划未获批准，任务已终止';
      emit({ type: 'task.failed', taskId, code: 'plan_rejected', message, retriable: false });
      deps.onStatus('failed', artifacts);
      return { status: 'failed', artifacts, summary: message, revisions };
    }
  }

  // 内核选择：默认走「计划驱动」保证既有链路稳定；SUPEREDU_KERNEL=pi 时改由 pi 内核逐步决策（同一套工具/审批/事件）
  if (process.env.SUPEREDU_KERNEL === 'pi') return runKernelPath(deps, steps, artifacts, toolCtx, emit);

  const saved: Checkpoint | undefined = deps.checkpoints.load(taskId);
  const startAt = saved?.cursor ?? 0;
  const total = Math.min(input.maxSteps ?? steps.length, steps.length);

  for (let i = startAt; i < total; i += 1) {
    if (deps.isCancelled()) {
      const message = '用户已取消任务';
      emit({ type: 'task.failed', taskId, code: 'cancelled', message, retriable: true });
      deps.onStatus('cancelled', artifacts);
      return { status: 'cancelled', artifacts, summary: message, revisions };
    }
    const step = steps[i];
    if (!step) continue;
    step.status = 'doing';
    emit({ type: 'plan.updated', taskId, steps });
    emit({ type: 'thinking.hint', taskId, stage: step.title });
    deps.checkpoints.save({ taskId, status: 'running', input, steps, cursor: i, artifacts: artifacts.map((a) => a.id), updatedAt: Date.now() });

    const capability = capabilityFor(step.kind);
    const provider = deps.router.pick(capability);
    const ctx = buildContext({ input, step, memory: deps.memory, citations: toolCtx.lastCitations ?? [], history, maxTokens: 24000 });
    let text = '';
    const calls: ModelToolCall[] = [];
    const briefs = deps.tools.specs().map((t) => ({ name: t.name, description: t.description, parameters: schemaOf(t) }));
    for await (const chunk of provider.stream({ capability, messages: ctx.messages, tools: briefs, hint: step.hint })) {
      if (chunk.type === 'delta') {
        text += chunk.text;
        tokens += Math.ceil(chunk.text.length / 2);
        emit({ type: 'token', taskId, delta: chunk.text });
      } else if (chunk.type === 'tool_call') {
        calls.push(chunk.call);
      }
    }
    if (tokens > TOKEN_LIMIT) emit({ type: 'budget.warning', taskId, used: tokens, limit: TOKEN_LIMIT });
    if (text.trim()) history.push({ role: 'assistant', content: text.trim() });

    for (const call of calls) {
      const level = classify(call.name, call.args).level as RiskLevel;
      if (level === 'L4') {
        emit({ type: 'tool.end', taskId, tool: call.name, status: 'error', resultDigest: '命中禁止清单，已拦截', latencyMs: 0 });
        continue;
      }
      if (needsHuman(level) && !deps.gate.sessionApproved(taskId, call.name)) {
        const asked = await deps.gate.ask({ taskId, level, action: call.name, preview: JSON.stringify(call.args).slice(0, 300) });
        if (asked.decision === 'reject' || asked.decision === 'read_only') {
          emit({ type: 'tool.end', taskId, tool: call.name, status: 'error', resultDigest: '用户拒绝执行', latencyMs: 0 });
          continue;
        }
        if (asked.decision === 'approve_session') deps.gate.rememberSession(taskId, call.name);
      }
      const started = Date.now();
      emit({ type: 'tool.start', taskId, tool: call.name, argsPreview: JSON.stringify(call.args).slice(0, 200), riskLevel: level });
      const result = await deps.tools.run(call.name, call.args, toolCtx);
      emit({ type: 'tool.end', taskId, tool: call.name, status: result.ok ? 'ok' : 'error', resultDigest: result.digest, latencyMs: Date.now() - started });
      if (result.citations?.length) {
        toolCtx.lastCitations = result.citations;
        emit({ type: 'citation', taskId, sources: result.citations });
      }
      if (result.artifact) {
        artifacts.push(result.artifact);
        const data = result.data as { path?: string } | undefined;
        produced.push({ artifact: result.artifact, path: typeof data?.path === 'string' ? data.path : undefined });
        emit({ type: 'artifact.created', taskId, artifact: result.artifact });
      }
      history.push({ role: 'tool', name: call.name, content: result.digest + (result.data ? ' | ' + JSON.stringify(result.data).slice(0, 400) : '') });
    }

    let ok = true;
    for (const item of produced) {
      if (!item.path) continue;
      const verdict = verifyArtifact(item.path);
      if (verdict.status === 'needs_revision') {
        ok = false;
        item.artifact.status = 'needs_revision';
        revisions.push(item.artifact.title + '：' + summarizeVerify(verdict));
        emit({ type: 'artifact.updated', taskId, artifact: { ...item.artifact } });
      } else {
        item.artifact.status = 'ready';
        emit({ type: 'artifact.updated', taskId, artifact: { ...item.artifact } });
      }
    }
    step.status = ok ? 'done' : 'blocked';
    emit({ type: 'plan.updated', taskId, steps });
    deps.checkpoints.save({ taskId, status: 'running', input, steps, cursor: i + 1, artifacts: artifacts.map((a) => a.id), updatedAt: Date.now() });
  }

  const status: TaskStatus = revisions.length ? 'needs_revision' : 'completed';
  const summary = artifacts.length
    ? '已完成 ' + artifacts.length + ' 个产物：' + artifacts.map((a) => a.title).join('、') + (revisions.length ? '（' + revisions.length + ' 项待修订）' : '')
    : '本次未产出产物，请调整描述后重试';
  emit({ type: 'task.completed', taskId, summary, artifacts });
  deps.onStatus(status, artifacts);
  deps.checkpoints.save({ taskId, status, input, steps, cursor: total, artifacts: artifacts.map((a) => a.id), updatedAt: Date.now() });
  return { status, artifacts, summary, revisions };
}

/** 内核路径：模型逐步决策跑完后，把计划视图、任务状态、断点一并对齐（前端契约不变） */
async function runKernelPath(
  deps: LoopDeps,
  steps: RuntimePlanStep[],
  artifacts: ArtifactRef[],
  toolCtx: ToolContext,
  emit: (event: AgentEvent) => void,
): Promise<LoopOutcome> {
  const { taskId, input } = deps;
  const outcome = await runPiTask({
    taskId,
    input,
    tools: deps.tools,
    gate: deps.gate,
    router: deps.router,
    events: deps.events,
    context: toolCtx,
    maxTurns: input.maxSteps,
    isCancelled: deps.isCancelled,
  });
  const done: RuntimePlanStep[] = steps.map((step) => ({ ...step, status: 'done' }));
  for (const artifact of outcome.artifacts) artifacts.push(artifact);
  emit({ type: 'plan.updated', taskId, steps: done });
  emit({ type: 'task.completed', taskId, summary: outcome.summary, artifacts });
  deps.onStatus('completed', artifacts);
  deps.checkpoints.save({ taskId, status: 'completed', input, steps: done, cursor: done.length, artifacts: artifacts.map((a) => a.id), updatedAt: Date.now() });
  return { status: 'completed', artifacts, summary: outcome.summary, revisions: [] };
}
