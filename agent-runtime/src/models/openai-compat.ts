/** OpenAI 兼容接入：一套实现覆盖 Ollama / vLLM / 校内网关 / 各类云 API（自定义 baseUrl 即可） */
import type { Capability, ModelChunk, ModelProvider, ModelRequest, ProviderKind } from './provider.ts';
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
  tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }>;
}
interface StreamShape { choices?: Array<{ delta?: DeltaShape; finish_reason?: string | null }> }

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
        messages: req.messages.map((m) => ({ role: m.role === 'tool' ? 'user' : m.role, content: m.content })),
      };
      if (tools) body.tools = tools;
      let res: Response;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(cfg.apiKey ? { Authorization: 'Bearer ' + cfg.apiKey } : {}),
          },
          body: JSON.stringify(body),
        });
      } catch (err) {
        yield { type: 'done', reason: 'error', message: '无法连接模型服务：' + (err instanceof Error ? err.message : String(err)) };
        return;
      }
      if (!res.ok || !res.body) {
        yield { type: 'done', reason: 'error', message: '模型服务返回 HTTP ' + res.status };
        return;
      }
      const reader = res.body.getReader();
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
          for (const tc of delta.tool_calls ?? []) {
            const idx = tc.index ?? 0;
            const item = calls.get(idx) ?? { id: tc.id ?? String(idx), name: '', args: '' };
            if (tc.id) item.id = tc.id;
            if (tc.function?.name) item.name += tc.function.name;
            if (tc.function?.arguments) item.args += tc.function.arguments;
            calls.set(idx, item);
          }
        }
      }
      if (calls.size) {
        for (const item of calls.values()) {
          let args: Record<string, unknown> = {};
          try { args = JSON.parse(item.args || '{}') as Record<string, unknown>; } catch { args = {}; }
          yield { type: 'tool_call', call: { id: item.id, name: item.name, args } };
        }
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
  return '未检测到外部模型配置（SUPEREDU_MODEL_BASE_URL / SUPEREDU_MODEL_NAME），当前使用离线脚本模型。';
}
