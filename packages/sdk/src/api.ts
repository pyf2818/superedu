/** 后端访问层：仅负责 HTTP 与 SSE 传输，不含业务状态（业务状态放各 feature 的 store） */
import type { AgentEvent } from './events.ts';

const BASE = (globalThis as { __SUPEREDU_API__?: string }).__SUPEREDU_API__ ?? '/api/v1';

/** 带状态码的错误：界面据此区分「没登录（401）」与「没权限（403）」，而不是只看文案 */
export class ApiError extends Error {
  status: number;
  path: string;

  constructor(status: number, path: string, detail: string) {
    // 有服务端说明就直接用它（界面展示给用户的是人话）；没有才退化成「API 500 /path」这种定位信息
    super(detail || 'API ' + status + ' ' + path);
    this.name = 'ApiError';
    this.status = status;
    this.path = path;
  }
}

/** 会话失效广播：由各端监听后回到登录页，避免每个请求都自己处理 401 */
export const UNAUTHORIZED_EVENT = 'superedu:unauthorized';

function notifyUnauthorized(path: string): void {
  const target = globalThis as { dispatchEvent?: (e: Event) => boolean; Event?: typeof Event };
  if (typeof target.dispatchEvent === 'function' && typeof target.Event === 'function') {
    target.dispatchEvent(new target.Event(UNAUTHORIZED_EVENT));
  }
  void path;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      ...init,
    });
  } catch {
    // 连不上后端（进程没起、端口被占、代理断开）：说清是环境问题，别让界面只报「登录失败」
    throw new ApiError(0, path, '连不上后端服务：请先运行 npm run dev（或 npm run dev:api）');
  }
  if (!res.ok) {
    // 服务端的 message 比「API 403」有用得多：把它带进异常，让界面能如实告诉用户被拒的原因
    let detail = '';
    try {
      const body = (await res.json()) as { message?: string; error?: string };
      detail = body.message ?? body.error ?? '';
    } catch {
      detail = '';
    }
    // 认证类接口自身的 401 是正常结果（未登录/口令错），不广播「会话过期」；业务接口的 401 才广播
    if (res.status === 401 && !path.startsWith('/auth/')) notifyUnauthorized(path);
    throw new ApiError(res.status, path, detail || (res.status >= 500 ? '后端服务未响应：请确认 npm run dev:api 仍在运行' : ''));
  }
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PATCH', body: body ? JSON.stringify(body) : undefined }),
  /** 资源地址：需要浏览器直接打开（iframe 源、下载链接）时用，不走 fetch */
  url: (path: string) => BASE + path,
};

/** 订阅任务事件流；返回取消函数。断线续传使用 lastEventId。Cookie 由浏览器同源自动携带。 */
export function subscribeTaskEvents(taskId: string, onEvent: (e: AgentEvent) => void): () => void {
  const source = new EventSource(BASE + '/tasks/' + taskId + '/stream');
  source.onmessage = (msg) => {
    try { onEvent(JSON.parse(msg.data) as AgentEvent); } catch { /* 忽略坏帧 */ }
  };
  return () => source.close();
}