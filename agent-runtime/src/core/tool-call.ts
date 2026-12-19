/** 单次工具调用：PreToolUse 门禁 → 审批 → 执行 → PostToolUse 验真 → 长结果落盘 → 原生 toolCallId 回灌 */
import type { AgentEvent, ArtifactRef, RiskLevel } from '../../../packages/sdk/src/index.ts';
import { classify, shouldAsk } from '../policy/levels.ts';
import type { ApprovalGate } from '../policy/approval.ts';
import { argsFingerprint } from '../policy/approval.ts';
import type { ToolRegistry } from '../tools/registry.ts';
import type { ModelMessage, ModelToolCall } from '../models/provider.ts';
import type { ToolContext } from './types.ts';
import type { TeamAssignment } from './subagents.ts';
import { FailureBreaker, offloadToolOutput } from './compaction.ts';
import { runPostToolHook, runPreToolHook } from './hooks.ts';
import { stageArtifact } from './artifact-revision.ts';

/** 同一产物最多自修轮数：超过后止损，避免模型在坏页面上无限循环 */
const MAX_REVISIONS = 2;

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
  /** 联网搜索开关放开的只读工具：子智能体白名单之外同样放行 */
  opened?: string[];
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

/** 内层工具执行：容器工具（REPL）调别的工具时也要过风险分级与审批，不能只做 schema 校验 */
function createInnerToolRunner(env: CallEnv): NonNullable<ToolContext['innerToolRunner']> {
  return async (name, args) => {
    // 与外层同一口径：成员白名单内的工具才能被容器工具内层调用，否则子智能体借 REPL 越权
    if (env.member && !env.member.tools.includes(name) && name !== 'ToolSearch' && !(env.opened?.includes(name))) {
      return { ok: false, digest: '内层调用超出 ' + env.member.agentName + ' 授权范围：' + name, error: 'denied' };
    }
    const level = classify(name, args).level as RiskLevel;
    if (level === 'L4') return { ok: false, digest: '内层调用命中禁止清单，已拦截：' + name, error: 'denied' };
    if (env.blocked.has(name)) return { ok: false, digest: '内层调用被拒绝（同一步内此前已拒绝）：' + name, error: 'denied' };
    const argsKey = argsFingerprint(args);
    if (shouldAsk(level, env.toolCtx.execMode) && !env.gate.sessionApproved(env.taskId, name, argsKey)) {
      const asked = await env.gate.ask({ taskId: env.taskId, level, action: name, preview: JSON.stringify(args).slice(0, 300) });
      if (asked.decision === 'reject' || asked.decision === 'read_only') {
        return { ok: false, digest: '用户' + (asked.decision === 'reject' ? '拒绝执行' : '要求只读') + '，内层调用未执行：' + name, error: 'denied' };
      }
      if (asked.decision === 'approve_session') env.gate.rememberSession(env.taskId, name, argsKey);
    }
    // start 先于执行发出：订阅方按「start → end」顺序观测，latencyMs 如实计内层耗时
    const started = Date.now();
    env.emit({ type: 'tool.start', taskId: env.taskId, tool: name, argsPreview: JSON.stringify(args).slice(0, 200), riskLevel: level });
    const result = await env.tools.run(name, args, env.toolCtx);
    env.breaker?.record(name, result.ok);
    env.emit({ type: 'tool.end', taskId: env.taskId, tool: name, status: result.ok ? 'ok' : 'error', resultDigest: result.digest, latencyMs: Date.now() - started });
    return result;
  };
}

export async function runToolCall(call: ModelToolCall, env: CallEnv): Promise<boolean> {
  const { taskId, emit, member } = env;
  if (env.blocked.has(call.name)) return refuse(call, env, '同一步内此前已被拒绝，不再重复执行');
  if (env.breaker?.tripped(call.name)) return refuse(call, env, '该工具连续多次报错已触发熔断，请更换方案或向用户确认');
  if (member && !member.tools.includes(call.name) && call.name !== 'ToolSearch' && !(env.opened?.includes(call.name))) {
    return refuse(call, env, member.agentName + ' 授权范围外已拒绝：' + call.name);
  }

  const pre = runPreToolHook(call.name, call.args, env.toolCtx);
  if (!pre.ok) return refuse(call, env, pre.reason ?? 'PreToolUse 门禁拦截');

  const level = classify(call.name, call.args).level as RiskLevel;
  if (level === 'L4') return refuse(call, env, '命中禁止清单，已拦截');
  // 会话级放行按（工具名 + 参数指纹）记账：批过一次不代表同工具换参数也能直接跑
  const argsKey = argsFingerprint(call.args);
  if (shouldAsk(level, env.toolCtx.execMode) && !env.gate.sessionApproved(taskId, call.name, argsKey)) {
    const asked = await env.gate.ask({ taskId, level, action: call.name, preview: JSON.stringify(call.args).slice(0, 300) });
    if (asked.decision === 'reject' || asked.decision === 'read_only') {
      return refuse(call, env, '用户' + (asked.decision === 'reject' ? '拒绝执行' : '要求只读') + '，本次未执行');
    }
    if (asked.decision === 'approve_session') env.gate.rememberSession(taskId, call.name, argsKey);
  }

  const started = Date.now();
  // 内层调用（REPL 的 tools.call）也要过同一套风险分级与审批：把内核执行器装进工具上下文
  env.toolCtx.innerToolRunner = createInnerToolRunner(env);
  emit({ type: 'tool.start', taskId, tool: call.name, argsPreview: JSON.stringify(call.args).slice(0, 200), riskLevel: level });
  const result = await env.tools.run(call.name, call.args, env.toolCtx);
  env.breaker?.record(call.name, result.ok);

  const hook = await runPostToolHook(call.name, result);
  let exhausted = false;
  if (result.artifact) {
    if (!hook.ok && hook.needsRevision) {
      result.artifact.status = 'needs_revision';
      // 同一产物的自修次数：前 MAX_REVISIONS 次回灌错误让模型重试，超过就止损
      const key = result.artifact.type + '|' + result.artifact.title;
      const count = (env.toolCtx.revisionCounts.get(key) ?? 0) + 1;
      env.toolCtx.revisionCounts.set(key, count);
      if (count > MAX_REVISIONS) {
        exhausted = true;
        // 标 failed 而非 needs_revision：stageArtifact 不再替换它，模型也不再被诱导重试
        result.artifact.status = 'failed';
      }
    }
    const data = result.data as { path?: string } | undefined;
    const filePath = typeof data?.path === 'string' ? data.path : undefined;
    // 自修重做时替换同名的旧失败版：否则旧的 needs_revision 会一直挂在清单里拖住 Stop 门禁。
    // stageArtifact 一步完成「移除旧版 + 加入新版」，调用方不要再 push。
    const staged = stageArtifact(env.artifacts, env.produced, result.artifact, filePath);
    result.artifact = staged;
    env.stepArtifacts.push(staged.title);
    emit({ type: 'artifact.created', taskId, artifact: staged });
    if (!hook.ok) {
      emit({
        type: 'hook.verify', taskId, target: staged.title, ok: false,
        detail: exhausted ? '自修已达 ' + MAX_REVISIONS + ' 轮上限，停止重试' : (hook.reason ?? '未通过验真'),
      });
    }
  }

  // 超限后不再说「请修正重试」（那会诱导模型无限循环），改为如实告知并让它换方案
  const digest = hook.ok ? result.digest
    : exhausted
      ? result.digest + '｜【自修已达 ' + MAX_REVISIONS + ' 轮上限，请勿再重试本产物；换方案或据实说明未完成原因】'
      : result.digest + '｜【验真未通过，请修正后重试】' + (hook.reason ?? '');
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
