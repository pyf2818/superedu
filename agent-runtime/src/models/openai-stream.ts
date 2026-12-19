/** OpenAI 兼容 SSE 流读取：空闲超时、逐行解析、工具调用拼接（与请求重试分开，便于单测与阅读） */
import type { ModelChunk } from './provider.ts';

interface DeltaShape {
  content?: string;
  reasoning_content?: string;
  tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }>;
}
interface StreamShape { choices?: Array<{ delta?: DeltaShape; finish_reason?: string | null }> }

interface CallAcc {
  id: string;
  name: string;
  args: string;
}

/** 响应体空闲超时：与网络异常分开，才能如实说「超时」而不是「读取失败」 */
export class BodyIdleTimeout extends Error {}

/**
 * 读一个数据块：两次数据块之间的空闲上限也要有。
 * 服务端返回 200 头后不续传时，reader.read() 会永远挂着——没有这道闸门，生成器就永久挂起。
 */
async function readChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  idleMs: number,
  abort: () => void,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // 挂兜底 catch：idle 超时后 abort() 让挂起的 reader.read() 以 AbortError 拒绝，
    // 此时 Promise.race 已由 BodyIdleTimeout 决出，这条拒绝若无人接管会在 Node 20 上成 unhandledRejection
    const pending = reader.read().catch(() => new Promise<never>(() => {}) as Promise<ReadableStreamReadResult<Uint8Array>>);
    return await Promise.race([
      pending,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          abort();
          reject(new BodyIdleTimeout());
        }, idleMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** 响应体读取失败的如实口径：取消就说取消，超时就说超时，不含糊成「失败」 */
function bodyErrorMessage(err: unknown, signal?: AbortSignal): string {
  if (signal?.aborted) return '请求已取消';
  if (err instanceof BodyIdleTimeout) return 'timeout: 读取模型响应体超时';
  const msg = err instanceof Error ? err.message : String(err);
  if (/abort/i.test(msg)) return 'timeout: 读取模型响应体中断（连接被中止）';
  return '读取模型响应体失败：' + msg;
}

/** 发送侧把工具名里的点号编码成了下划线（openai-compat.encodeToolName），这里对称还原：只还第一个下划线，
 *  因为工具命名是「namespace.name」两段式，namespace 本身不带下划线，后面的子名即使含下划线也不动。 */
export function decodeToolName(name: string): string {
  return name.replace('_', '.');
}

function parseCalls(calls: Map<number, CallAcc>): ModelChunk[] {
  const out: ModelChunk[] = [];
  for (const item of calls.values()) {
    let args: Record<string, unknown> = {};
    try { args = JSON.parse(item.args || '{}') as Record<string, unknown>; } catch { args = {}; }
    out.push({ type: 'tool_call', call: { id: item.id, name: decodeToolName(item.name), args } });
  }
  return out;
}

/** 解析一行 SSE data: 负载；内容/推理增量立即可见，工具调用先累积参数 */
function applyLine(line: string, calls: Map<number, CallAcc>): ModelChunk[] {
  const trimmed = line.trim();
  if (!trimmed.startsWith('data:')) return [];
  const payload = trimmed.slice(5).trim();
  if (!payload || payload === '[DONE]') return [];
  let parsed: StreamShape;
  try { parsed = JSON.parse(payload) as StreamShape; } catch { return []; }
  const delta = parsed.choices?.[0]?.delta;
  if (!delta) return [];
  const out: ModelChunk[] = [];
  if (typeof delta.content === 'string' && delta.content) out.push({ type: 'delta', text: delta.content });
  if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
    out.push({ type: 'reasoning', text: delta.reasoning_content });
  }
  for (const tc of delta.tool_calls ?? []) {
    const idx = tc.index ?? 0;
    const item = calls.get(idx) ?? { id: tc.id ?? 'tc-' + idx, name: '', args: '' };
    if (tc.id) item.id = tc.id;
    if (tc.function?.name) item.name += tc.function.name;
    if (tc.function?.arguments) item.args += tc.function.arguments;
    calls.set(idx, item);
  }
  return out;
}

/** 读完整个响应体：产出增量块，最后以一个 done 块收尾（tool_calls / stop / error） */
export async function* readSseChunks(
  body: ReadableStream<Uint8Array>,
  idleMs: number,
  abort: () => void,
  signal?: AbortSignal,
): AsyncIterable<ModelChunk> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const calls = new Map<number, CallAcc>();
  while (true) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await readChunk(reader, idleMs, abort);
    } catch (err) {
      reader.cancel().catch(() => {});
      yield { type: 'done', reason: 'error', message: bodyErrorMessage(err, signal) };
      return;
    }
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      for (const item of applyLine(line, calls)) yield item;
    }
  }
  if (calls.size) {
    for (const tc of parseCalls(calls)) yield tc;
    yield { type: 'done', reason: 'tool_calls' };
    return;
  }
  yield { type: 'done', reason: 'stop' };
}
