/** 单步模型执行与产物验真辅助：保持 loop.ts 精炼可读 */
import type { AgentEvent, ArtifactRef, Platform } from '../../../packages/sdk/src/index.ts';
import { summarizeVerify, verifyArtifact } from './verifier.ts';
import { buildContext } from './context.ts';
import { runToolCall } from './tool-call.ts';
import type { FailureBreaker } from './compaction.ts';
import type { ApprovalGate } from '../policy/approval.ts';
import type { ToolRegistry } from '../tools/registry.ts';
import type { ToolSpec } from '../tools/types.ts';
import type { Capability, ModelMessage, ModelProvider, ModelToolCall } from '../models/provider.ts';
import { AgentModelError } from '../models/errors.ts';
import type { RuntimePlanStep, TaskInput, ToolContext } from './types.ts';
import type { TeamAssignment } from './subagents.ts';
import { evidenceOf } from './evidence.ts';

const TURNS_PER_STEP = 5;
/** 联网搜索开关放开的能力：都是只读检索，子智能体同样可用 */
const WEB_SEARCH_TOOLS = ['WebSearch', 'WebFetch'];

export function capabilityFor(kind: string): Capability {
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

export interface StepRunArgs {
  taskId: string;
  input: TaskInput;
  tools: ToolRegistry;
  gate: ApprovalGate;
  memory: string;
  step: RuntimePlanStep;
  stepIndex: number;
  provider: ModelProvider;
  capability: Capability;
  member?: TeamAssignment;
  history: ModelMessage[];
  toolCtx: ToolContext;
  artifacts: ArtifactRef[];
  produced: Array<{ artifact: ArtifactRef; path?: string }>;
  stepArtifacts: string[];
  breaker: FailureBreaker;
  emit: (e: AgentEvent) => void;
}

export async function runStepTurns(args: StepRunArgs): Promise<{ tokens: number; error?: AgentModelError }> {
  const { taskId, input, tools, gate, memory, step, stepIndex, provider, capability, member, history, toolCtx, artifacts, produced, stepArtifacts, breaker, emit } = args;
  const blocked = new Set<string>();
  let tokens = 0;

  for (let turn = 0; turn < TURNS_PER_STEP; turn += 1) {
    const opened = input.webSearch ? WEB_SEARCH_TOOLS : [];
    const coreList = tools.coreSpecs(input.platform as Platform, toolCtx.unlockedTools, opened);
    const briefs = coreList
      .filter((t) => !member || member.tools.includes(t.name) || t.name === 'ToolSearch' || opened.includes(t.name))
      .map((t) => ({ name: t.name, description: t.description, parameters: schemaOf(t) }));

    const ctx = buildContext({
      input,
      step,
      memory,
      citations: evidenceOf(toolCtx),
      history,
      maxTokens: 24_000,
      subagentRole: member ? member.agentName + '（' + member.role + '）' : undefined,
    });
    if (ctx.compacted) {
      const savedRatio = ctx.beforeTokens > 0 ? Math.round((1 - ctx.estimatedTokens / ctx.beforeTokens) * 100) / 100 : 0;
      emit({ type: 'context.compacted', taskId, beforeTokens: ctx.beforeTokens, afterTokens: ctx.estimatedTokens, savedRatio });
    }

    const calls: ModelToolCall[] = [];
    let text = '';
    let reasoning = '';
    let failure = '';
    for await (const chunk of provider.stream({
      capability,
      messages: ctx.messages,
      tools: briefs,
      reasoningEffort: input.reasoningEffort,
    })) {
      if (chunk.type === 'delta') {
        text += chunk.text;
        tokens += Math.ceil(chunk.text.length / 2);
        emit({ type: 'token', taskId, delta: chunk.text });
      } else if (chunk.type === 'reasoning') {
        // 思考链单独攒：不进正文 token 流，但要留在历史里供思考模式逐轮回传
        reasoning += chunk.text;
      } else if (chunk.type === 'tool_call') {
        calls.push(chunk.call);
      } else if (chunk.type === 'done' && chunk.reason === 'error') {
        failure = chunk.message ?? '模型调用失败';
      }
    }
    if (failure) {
      const code = failure.startsWith('timeout:') ? 'model_timeout' : failure.startsWith('rate_limit:') ? 'model_rate_limit' : 'model_error';
      return { tokens, error: new AgentModelError(code, '第 ' + (stepIndex + 1) + ' 步模型调用失败：' + failure, '检查模型服务与密钥后重试', true) };
    }
    const thought = reasoning.trim() || undefined;
    if (calls.length) {
      history.push({ role: 'assistant', content: text.trim(), toolCalls: calls, ...(thought ? { reasoning: thought } : {}) });
      for (const call of calls) {
        await runToolCall(call, { taskId, tools, gate, emit, toolCtx, artifacts, produced, history, stepArtifacts, blocked, member, breaker, opened });
      }
    } else {
      if (text.trim() || thought) {
        history.push({ role: 'assistant', content: text.trim(), ...(thought ? { reasoning: thought } : {}) });
      }
      break;
    }
  }
  return { tokens };
}

export function verifyProduced(produced: Array<{ artifact: ArtifactRef; path?: string }>, taskId: string, emit: (e: AgentEvent) => void): string[] {
  const revisions: string[] = [];
  for (const item of produced) {
    if (!item.path) continue;
    // failed 是终态（自修超限后落的）：finalize 不得把它翻回 ready，否则坏产物会被当成功交付
    if (item.artifact.status === 'failed') {
      revisions.push(item.artifact.title + '：自修已达上限仍未通过验真');
      emit({ type: 'artifact.updated', taskId, artifact: { ...item.artifact } });
      continue;
    }
    const verdict = verifyArtifact(item.path);
    if (verdict.status === 'needs_revision' || item.artifact.status === 'needs_revision') {
      item.artifact.status = 'needs_revision';
      const msg = verdict.status === 'needs_revision' ? summarizeVerify(verdict) : '未通过渲染或质量检查';
      revisions.push(item.artifact.title + '：' + msg);
      emit({ type: 'artifact.updated', taskId, artifact: { ...item.artifact } });
      emit({ type: 'hook.verify', taskId, target: item.artifact.title, ok: false, detail: msg });
    } else {
      item.artifact.status = 'ready';
      emit({ type: 'artifact.updated', taskId, artifact: { ...item.artifact } });
      emit({ type: 'hook.verify', taskId, target: item.artifact.title, ok: true, detail: summarizeVerify(verdict) });
    }
  }
  return revisions;
}
