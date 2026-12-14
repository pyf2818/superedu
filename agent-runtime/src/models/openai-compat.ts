/** OpenAI 兼容接入：原生 tool_calls / tool_call_id 协议 + 超时退避重试，覆盖 DeepSeek / Qwen / Ollama / 网关 */
import type { Capability, ModelChunk, ModelMessage, ModelProvider, ModelRequest, ProviderKind } from './provider.ts';
import { parseCapabilities } from './provider.ts';

export interface OpenAiCompatConfig {
  id: string;
  label: string;
  baseUrl: string;
  apiKey?: string;
  model: string;
  capabilities: Capability[];
  kind?: ProviderKind;
}

interface DeltaShape {
  content?: string;
  reasoning_content?: string;
  tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }>;
}
interface StreamShape { choices?: Array<{ delta?: DeltaShape; finish_reason?: string | null }> }

const REQUEST_TIMEOUT_MS = 60_000;
const RETRY_STATUSES = new Set([429, 502, 503, 504]);

interface Pairing {
  /** 下标：可以保留原生 tool_calls 的 assistant 消息 */
  intact: Set<number>;
  /** 下标：已被有效 assistant 认领、可保留原生 role=tool 的 tool 消息 */
  responded: Set<number>;
}

/**
 * 按 tool_call_id 精确配对。
 * OpenAI / DeepSeek / 通义都会强校验「assistant 的每次调用必须有且仅有一条 tool 响应」，
 * 违反即 400；Ollama 不校验，但会静默失配。压缩剪枝、pi 适配缺 id、模型复用 id 都会制造孤儿。
 * 只要某条 assistant 有一个调用配不上，整组作废——绝不做「半边降级」，那只会把另一半变成孤儿。
 */
function pairToolResponses(messages: ModelMessage[]): Pairing {
  const byId = new Map<string, number[]>();
  messages.forEach((m, i) => {
    if (m.role !== 'tool' || !m.toolCallId) return;
    const list = byId.get(m.toolCallId) ?? [];
    list.push(i);
    byId.set(m.toolCallId, list);
  });

  const intact = new Set<number>();
  const responded = new Set<number>();
  messages.forEach((m, i) => {
    if (m.role !== 'assistant' || !m.toolCalls?.length) return;
    const picks: number[] = [];
    for (const call of m.toolCalls) {
      const next = (byId.get(call.id) ?? []).find((idx) => !responded.has(idx));
      if (next === undefined) { picks.length = 0; break; }
      picks.push(next);
    }
    if (!picks.length) return;
    for (const idx of picks) responded.add(idx);
    intact.add(i);
  });
  return { intact, responded };
}

/** 将内部消息序列化为标准 OpenAI Chat Completions 消息数组，保证发出的消息满足 tool 配对不变量 */
export function serializeMessages(messages: ModelMessage[]): Array<Record<string, unknown>> {
  const { intact, responded } = pairToolResponses(messages);
  const out: Array<Record<string, unknown>> = [];
  messages.forEach((m, i) => {
    if (m.role === 'assistant' && m.toolCalls?.length) {
      if (!intact.has(i)) {
        // 成对降级：调用意图转成文本，模型仍「看得见」刚才想做什么，但不再触发配对校验
        const calls = m.toolCalls.map((tc) => '- ' + tc.name + ' ' + JSON.stringify(tc.args ?? {})).join('\n');
        out.push({ role: 'assistant', content: [m.content, '[工具调用已降级为文本]\n' + calls].filter(Boolean).join('\n\n') });
      } else {
        const wire: Record<string, unknown> = {
          role: 'assistant',
          content: m.content || null,
          tool_calls: m.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: JSON.stringify(tc.args ?? {}) },
          })),
        };
        // DeepSeek 思考模式：带 tools 的每一轮都要原样回传 reasoning_content，否则下一轮 400
        if (m.reasoning) wire.reasoning_content = m.reasoning;
        out.push(wire);
      }
      return;
    }
    if (m.role === 'assistant' && m.reasoning) {
      // 纯文本回答轮也要回传思考链（官方要求：包括未发生工具调用的轮次）
      out.push({ role: 'assistant', content: m.content, reasoning_content: m.reasoning });
      return;
    }
    if (m.role === 'tool') {
      // 只有被有效 assistant 认领的结果才是合法 tool 消息；孤儿/缺 id 一律转文本，避免独立的 tool 角色
      if (m.toolCallId && responded.has(i)) {
        out.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content });
      } else {
        out.push({ role: 'user', content: '[工具结果 ' + (m.name ?? '') + '] ' + m.content });
      }
      return;
    }
    out.push({ role: m.role, content: m.content });
  });
  return out;
}

async function sleepMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

async function fetchWithRetry(url: string, init: RequestInit, signal?: AbortSignal): Promise<{ res?: Response; error?: string }> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => ac.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, { ...init, signal: ac.signal });
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (res.ok && res.body) return { res };
      if (!RETRY_STATUSES.has(res.status) || attempt === 2) {
        const tag = res.status === 429 ? 'rate_limit: ' : '';
        return { error: tag + '模型服务返回 HTTP ' + res.status };
      }
    } catch (err) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) return { error: '请求已取消' };
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt === 2) return { error: (/abort/i.test(msg) ? 'timeout: ' : '') + '无法连接模型服务：' + msg };
    }
    await sleepMs(400 * (2 ** attempt), signal);
  }
  return { error: '模型服务不可用' };
}

function parseCalls(calls: Map<number, { id: string; name: string; args: string }>): ModelChunk[] {
  const out: ModelChunk[] = [];
  for (const item of calls.values()) {
    let args: Record<string, unknown> = {};
    try { args = JSON.parse(item.args || '{}') as Record<string, unknown>; } catch { args = {}; }
    out.push({ type: 'tool_call', call: { id: item.id, name: item.name, args } });
  }
  return out;
}

export function createOpenAiCompatProvider(cfg: OpenAiCompatConfig): ModelProvider {
  return {
    id: cfg.id,
    label: cfg.label,
    kind: cfg.kind ?? 'remote',
    capabilities: cfg.capabilities,
    available: () => Boolean(cfg.baseUrl && cfg.model),
    async *stream(req: ModelRequest): AsyncIterable<ModelChunk> {
      const tools = req.tools.length
        ? req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: JSON.parse(t.parameters) } }))
        : undefined;
      const url = cfg.baseUrl.replace(/\/$/, '') + '/chat/completions';
      const body: Record<string, unknown> = {
        model: cfg.model,
        stream: true,
        temperature: 0.3,
        messages: serializeMessages(req.messages),
      };
      if (tools) body.tools = tools;
      if (req.maxOutputTokens) body.max_tokens = req.maxOutputTokens;
      if (req.reasoningEffort) body.reasoning_effort = req.reasoningEffort;

      const opened = await fetchWithRetry(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(cfg.apiKey ? { Authorization: 'Bearer ' + cfg.apiKey } : {}),
        },
        body: JSON.stringify(body),
      }, req.signal);

      if (!opened.res?.body) {
        yield { type: 'done', reason: 'error', message: opened.error ?? '模型服务未返回流' };
        return;
      }

      const reader = opened.res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const calls = new Map<number, { id: string; name: string; args: string }>();
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          let parsed: StreamShape;
          try { parsed = JSON.parse(payload) as StreamShape; } catch { continue; }
          const delta = parsed.choices?.[0]?.delta;
          if (!delta) continue;
          if (typeof delta.content === 'string' && delta.content) yield { type: 'delta', text: delta.content };
          if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
            yield { type: 'reasoning', text: delta.reasoning_content };
          }
          for (const tc of delta.tool_calls ?? []) {
            const idx = tc.index ?? 0;
            const item = calls.get(idx) ?? { id: tc.id ?? 'tc-' + idx, name: '', args: '' };
            if (tc.id) item.id = tc.id;
            if (tc.function?.name) item.name += tc.function.name;
            if (tc.function?.arguments) item.args += tc.function.arguments;
            calls.set(idx, item);
          }
        }
      }
      if (calls.size) {
        for (const tc of parseCalls(calls)) yield tc;
        yield { type: 'done', reason: 'tool_calls' };
        return;
      }
      yield { type: 'done', reason: 'stop' };
    },
  };
}

/** 从环境变量构造一个外部模型 provider（Ollama 默认 http://localhost:11434/v1） */
export function providerFromEnv(env: Record<string, string | undefined>): ModelProvider | null {
  const baseUrl = env.SUPEREDU_MODEL_BASE_URL;
  const model = env.SUPEREDU_MODEL_NAME;
  if (!baseUrl || !model) return null;
  return createOpenAiCompatProvider({
    id: 'configured',
    label: '自定义模型（' + model + '）',
    baseUrl,
    apiKey: env.SUPEREDU_MODEL_API_KEY,
    model,
    capabilities: parseCapabilities(env.SUPEREDU_MODEL_CAPS),
    kind: env.SUPEREDU_MODEL_KIND === 'local' ? 'local' : 'remote',
  });
}

export function missingModelHint(): string {
  return '未检测到外部模型配置（SUPEREDU_MODEL_BASE_URL / SUPEREDU_MODEL_NAME）：请在设置页填写模型名与接口地址，保存后重启后端服务。';
}
