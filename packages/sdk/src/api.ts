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
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  /** 资源地址：需要浏览器直接打开（iframe 源、下载链接）时用，不走 fetch */
  url: (path: string) => BASE + path,
};

/**
 * 订阅任务事件流；返回取消函数。断线续传使用 lastEventId。Cookie 由浏览器同源自动携带。
 * onError 在流断开时触发（后端重启、代理断开）：界面据此提示「连接中断，点击重连」，不假装还在执行。
 * since 是已收到的最后一帧序号：重连时带上它，服务端只补发新帧，不会把旧事件重放一遍。
 */
export function subscribeTaskEvents(
  taskId: string,
  onEvent: (e: AgentEvent, seq: number) => void,
  onError?: (err: Error) => void,
  since = 0,
): () => void {
  const source = new EventSource(BASE + '/tasks/' + taskId + '/stream' + (since > 0 ? '?since=' + since : ''));
  source.onmessage = (msg) => {
    let event: AgentEvent;
    try {
      event = JSON.parse(msg.data) as AgentEvent;
    } catch {
      return; // 忽略坏帧
    }
    const seq = Number(msg.lastEventId) || 0;
    onEvent(event, seq);
    // 终态就收流：服务端 60ms 后也会关，客户端主动关可以避免浏览器几秒后自动重连挂一条空连接
    if (event.type === 'task.completed' || event.type === 'task.failed') source.close();
  };
  source.onerror = () => {
    // 断流后浏览器会自己反复重连（后端已重启时只会拿到 404）：停掉它，把选择权交回界面
    source.close();
    onError?.(new Error('事件流连接中断'));
  };
  return () => source.close();
}