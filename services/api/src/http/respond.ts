/** HTTP 响应工具：统一 JSON/SSE/正文读写与开发期 CORS */
import type { IncomingMessage, ServerResponse } from 'node:http';

export function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS,PATCH,DELETE',
    'Access-Control-Allow-Headers': 'Content-Type,Last-Event-ID',
  };
}

/** 带 HTTP 状态码的业务错误：路由/守卫抛出后由 router 统一按状态返回，4xx 是客户端错，不当服务端错处理 */
export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function sendJson(res: ServerResponse, status: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...corsHeaders(),
  });
  res.end(body);
}

export function sendText(res: ServerResponse, status: number, text: string, type = 'text/plain; charset=utf-8', extra: Record<string, string> = {}): void {
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(text),
    ...corsHeaders(),
    ...extra,
  });
  res.end(text);
}

/** 二进制下发（Word/Excel/PPT/PDF 等产物）：必须按字节写入，否则中文与压缩流会被破坏 */
export function sendBinary(res: ServerResponse, status: number, data: Uint8Array, type: string, extra: Record<string, string> = {}): void {
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': data.byteLength,
    'Cache-Control': 'no-store',
    ...corsHeaders(),
    ...extra,
  });
  res.end(Buffer.from(data));
}

export function sseHead(res: ServerResponse): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache,no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    ...corsHeaders(),
  });
}

export function sseSend(res: ServerResponse, id: number, payload: unknown): void {
  res.write('id: ' + id + '\n' + 'data: ' + JSON.stringify(payload) + '\n\n');
}

export function sseComment(res: ServerResponse, text: string): void {
  res.write(': ' + text + '\n\n');
}

export async function readBody(req: IncomingMessage, limit = 8 * 1024 * 1024): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    size += buf.length;
    if (size > limit) throw new HttpError(413, '请求体过大');
    chunks.push(buf);
  }
  if (!chunks.length) return {};
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new HttpError(400, '请求体不是合法 JSON');
  }
}

export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}
