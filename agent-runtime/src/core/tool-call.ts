/** 单次工具调用：PreToolUse 门禁 → 审批 → 执行 → PostToolUse 验真 → 长结果落盘 → 原生 toolCallId 回灌 */
import type { AgentEvent, ArtifactRef, RiskLevel } from '../../../packages/sdk/src/index.ts';
import { classify, needsHuman } from '../policy/levels.ts';
import type { ApprovalGate } from '../policy/approval.ts';
import type { ToolRegistry } from '../tools/registry.ts';
import type { ModelMessage, ModelToolCall } from '../models/provider.ts';
import type { ToolContext } from './types.ts';
import type { TeamAssignment } from './subagents.ts';
import { FailureBreaker, offloadToolOutput } from './compaction.ts';
import { runPostToolHook, runPreToolHook } from './hooks.ts';

export interface CallEnv {
  taskId: string;
  tools: ToolRegistry;
  gate: ApprovalGate;
  emit: (event: AgentEvent) => void;
  toolCtx: ToolContext;
  artifacts: ArtifactRef[];
  produced: Array<{ artifact: ArtifactRef; path?: string }>;
  history: ModelMessage[];
  stepArtifacts: string[];
  member?: TeamAssignment;
  blocked: Set<string>;
  breaker?: FailureBreaker;
  seq?: number;
}

function pushToolResult(env: CallEnv, call: ModelToolCall, content: string): void {
  env.history.push({ role: 'tool', name: call.name, toolCallId: call.id, content });
}

function refuse(call: ModelToolCall, env: CallEnv, digest: string): false {
  const { taskId, emit, member } = env;
  env.blocked.add(call.name);
  pushToolResult(env, call, '未执行：' + digest);
  emit({ type: 'tool.end', taskId, tool: call.name, status: 'error', resultDigest: digest, latencyMs: 0 });
  if (member) {
    emit({ type: 'subagent.progress', taskId, agentId: member.agentId, agentName: member.agentName, line: '未执行 ' + call.name + '：' + digest.slice(0, 60) });
  }
  return false;
}

export async function runToolCall(call: ModelToolCall, env: CallEnv): Promise<boolean> {
  const { taskId, emit, member } = env;
  if (env.blocked.has(call.name)) return refuse(call, env, '同一步内此前已被拒绝，不再重复执行');
  if (env.breaker?.tripped(call.name)) return refuse(call, env, '该工具连续多次报错已触发熔断，请更换方案或向用户确认');
  if (member && !member.tools.includes(call.name) && call.name !== 'ToolSearch') {
    return refuse(call, env, member.agentName + ' 授权范围外已拒绝：' + call.name);
  }

  const pre = runPreToolHook(call.name, call.args, env.toolCtx);
  if (!pre.ok) return refuse(call, env, pre.reason ?? 'PreToolUse 门禁拦截');

  const level = classify(call.name, call.args).level as RiskLevel;
  if (level === 'L4') return refuse(call, env, '命中禁止清单，已拦截');
  if (needsHuman(level) && !env.gate.sessionApproved(taskId, call.name)) {
    const asked = await env.gate.ask({ taskId, level, action: call.name, preview: JSON.stringify(call.args).slice(0, 300) });
    if (asked.decision === 'reject' || asked.decision === 'read_only') {
      return refuse(call, env, '用户' + (asked.decision === 'reject' ? '拒绝执行' : '要求只读') + '，本次未执行');
    }
    if (asked.decision === 'approve_session') env.gate.rememberSession(taskId, call.name);
  }

  const started = Date.now();
  emit({ type: 'tool.start', taskId, tool: call.name, argsPreview: JSON.stringify(call.args).slice(0, 200), riskLevel: level });
  const result = await env.tools.run(call.name, call.args, env.toolCtx);
  env.breaker?.record(call.name, result.ok);

  const hook = await runPostToolHook(call.name, result);
  if (result.artifact) {
    if (!hook.ok && hook.needsRevision) result.artifact.status = 'needs_revision';
    env.artifacts.push(result.artifact);
    env.stepArtifacts.push(result.artifact.title);
    const data = result.data as { path?: string } | undefined;
    env.produced.push({ artifact: result.artifact, path: typeof data?.path === 'string' ? data.path : undefined });
    emit({ type: 'artifact.created', taskId, artifact: result.artifact });
    if (!hook.ok) emit({ type: 'hook.verify', taskId, target: result.artifact.title, ok: false, detail: hook.reason ?? '未通过验真' });
  }

  const digest = hook.ok ? result.digest : result.digest + '｜【验真未通过】' + (hook.reason ?? '');
  emit({ type: 'tool.end', taskId, tool: call.name, status: result.ok && hook.ok ? 'ok' : 'error', resultDigest: digest, latencyMs: Date.now() - started });
  if (member) {
    emit({ type: 'subagent.progress', taskId, agentId: member.agentId, agentName: member.agentName, line: member.stepTitle + ' · ' + call.name + ' ' + digest.slice(0, 80) });
  }
  if (result.citations?.length) {
    env.toolCtx.lastCitations = result.citations;
    emit({ type: 'citation', taskId, sources: result.citations });
  }

  const rawText = digest + (result.data ? ' | ' + JSON.stringify(result.data) : '');
  const seq = (env.seq ?? 0) + 1;
  env.seq = seq;
  const compactOut = offloadToolOutput(env.toolCtx.workspace.tasks, taskId, seq, rawText);
  pushToolResult(env, call, compactOut);
  return result.ok && hook.ok;
}
