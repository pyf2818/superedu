/** OpenAI 兼容接入：原生 tool_calls / tool_call_id 协议 + 超时退避重试，覆盖 DeepSeek / Qwen / Ollama / 网关 */
import type { Capability, ModelChunk, ModelMessage, ModelProvider, ModelRequest, ProviderKind } from './provider.ts';
import { parseCapabilities } from './provider.ts';
import { readSseChunks } from './openai-stream.ts';

export interface OpenAiCompatConfig {
  id: string;
  label: string;
  baseUrl: string;
  apiKey?: string;
  model: string;
  capabilities: Capability[];
  kind?: ProviderKind;
  /** 响应头超时（毫秒），默认 60s */
  requestTimeoutMs?: number;
  /** 响应体整体上限（毫秒），默认 5min：覆盖整个响应体生命周期 */
  bodyTimeoutMs?: number;
  /** 响应体两次数据块之间的空闲上限（毫秒），默认 60s */
  bodyIdleTimeoutMs?: number;
}

const REQUEST_TIMEOUT_MS = 60_000;
const BODY_TIMEOUT_MS = 300_000;
const BODY_IDLE_TIMEOUT_MS = 60_000;
const RETRY_STATUSES = new Set([429, 502, 503, 504]);

/**
 * 桌面打包版（SUPEREDU_DESKTOP=1）里，用户常照着本地模型服务的启动日志填 0.0.0.0。
 * 那是服务端的「监听所有网卡」，不是可以连接的目标；作为客户端只能改走本机回环。
 * 只在桌面版改写，且只认这两个字面量：云元数据等其它受限地址不在这里放开。
 */
export function requestBaseUrl(baseUrl: string, env: Record<string, string | undefined> = process.env): string {
  if (env.SUPEREDU_DESKTOP !== '1') return baseUrl;
  return baseUrl.replace(/^(https?:\/\/)(0\.0\.0\.0|\[::\])(?=[:/]|$)/i, '$1127.0.0.1');
}

/** 三段超时口径：响应头、响应体整体、响应体两次数据块之间的空闲 */
interface StreamLimits {
  requestMs: number;
  bodyMs: number;
  idleMs: number;
}

function limitsOf(cfg: OpenAiCompatConfig): StreamLimits {
  return {
    requestMs: cfg.requestTimeoutMs ?? REQUEST_TIMEOUT_MS,
    bodyMs: cfg.bodyTimeoutMs ?? BODY_TIMEOUT_MS,
    idleMs: cfg.bodyIdleTimeoutMs ?? BODY_IDLE_TIMEOUT_MS,
  };
}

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

/** 已打开的响应：看门狗要一直活到响应体读完，所以把清理与中断都交回调用方 */
interface OpenedResponse {
  res: Response;
  /** 响应体读完或出错后调用：清掉看门狗与取消监听 */
  release: () => void;
  /** 强制中断（读超时/出错时用） */
  abort: () => void;
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  signal: AbortSignal | undefined,
  limits: StreamLimits,
): Promise<{ opened?: OpenedResponse; error?: string }> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    // 取消后不再重试：对已经 aborted 的 signal 再绑监听器也不会触发，只能先查一次
    if (signal?.aborted) return { error: '请求已取消' };
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    if (signal?.aborted) ac.abort();
    else signal?.addEventListener('abort', onAbort, { once: true });
    let headerTimer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => ac.abort(), limits.requestMs);
    let bodyTimer: ReturnType<typeof setTimeout> | undefined;
    const release = () => {
      if (headerTimer) clearTimeout(headerTimer);
      if (bodyTimer) clearTimeout(bodyTimer);
      signal?.removeEventListener('abort', onAbort);
    };
    try {
      const res = await fetch(url, { ...init, signal: ac.signal });
      if (headerTimer) {
        clearTimeout(headerTimer);
        headerTimer = undefined;
      }
      if (res.ok && res.body) {
        // 响应头已到：看门狗换成覆盖整个响应体生命周期的版本，读完或异常才清
        bodyTimer = setTimeout(() => ac.abort(), limits.bodyMs);
        return { opened: { res, release, abort: () => ac.abort() } };
      }
      release();
      if (!RETRY_STATUSES.has(res.status) || attempt === 2) {
        const tag = res.status === 429 ? 'rate_limit: ' : '';
        // 4xx（如 DeepSeek 校验工具名/字段）响应体给出具体拒绝原因，前端据此能看到「为什么 400」而不是一句干巴巴的 HTTP 400
        let detail = '';
        try {
          const text = await res.text();
          if (text) {
            try { detail = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? text.slice(0, 300); }
            catch { detail = text.slice(0, 300); }
          }
        } catch { /* 读取失败就只给状态码 */ }
        return { error: tag + '模型服务返回 HTTP ' + res.status + (detail ? '：' + detail : '') };
      }
    } catch (err) {
      release();
      if (signal?.aborted) return { error: '请求已取消' };
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt === 2) return { error: (/abort/i.test(msg) ? 'timeout: ' : '') + '无法连接模型服务：' + msg };
    }
    await sleepMs(400 * (2 ** attempt), signal);
  }
  return { error: '模型服务不可用' };
}

export function createOpenAiCompatProvider(cfg: OpenAiCompatConfig): ModelProvider {
  return {
    id: cfg.id,
    label: cfg.label,
    kind: cfg.kind ?? 'remote',
    capabilities: cfg.capabilities,
    available: () => Boolean(cfg.baseUrl && cfg.model),
    async *stream(req: ModelRequest): AsyncIterable<ModelChunk> {
      // DeepSeek 函数名只允许 [a-zA-Z0-9_-]，而我们用「namespace.name」命名（fs.read / kb.search）。
      // 发送时把点号编码成下划线；接收时在 openai-stream 里按同一张表还原，保证与注册表点号名匹配。
      const encodeToolName = (name: string): string => name.replace(/\./g, '_');
      const tools = req.tools.length
        ? req.tools.map((t) => ({ type: 'function', function: { name: encodeToolName(t.name), description: t.description, parameters: JSON.parse(t.parameters) } }))
        : undefined;
      const url = requestBaseUrl(cfg.baseUrl).replace(/\/$/, '') + '/chat/completions';
      const body: Record<string, unknown> = {
        model: cfg.model,
        stream: true,
        temperature: 0.3,
        messages: serializeMessages(req.messages),
      };
      if (tools) body.tools = tools;
      if (req.maxOutputTokens) body.max_tokens = req.maxOutputTokens;
      if (req.reasoningEffort) body.reasoning_effort = req.reasoningEffort;

      const limits = limitsOf(cfg);
      const opened = await fetchWithRetry(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(cfg.apiKey ? { Authorization: 'Bearer ' + cfg.apiKey } : {}),
        },
        body: JSON.stringify(body),
      }, req.signal, limits);

      if (!opened.opened?.res?.body) {
        yield { type: 'done', reason: 'error', message: opened.error ?? '模型服务未返回流' };
        return;
      }

      const { res, release, abort } = opened.opened;
      // 上面已对 !res.body 提前 return，这里非空断言即可（TS 跨解构不收窄）
      try {
        for await (const chunk of readSseChunks(res.body!, limits.idleMs, abort, req.signal)) yield chunk;
      } finally {
        // 响应体读完或出错：看门狗与取消监听都在这里收口，不留悬挂的定时器
        release();
      }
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
