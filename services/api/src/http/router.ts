/** 极小路由：只支持静态段与 :param，够用且无依赖。同时承担「谁在调用」的统一判定（会话 → 身份 → 角色策略） */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { sendJson } from './respond.ts';
import { clearSessionCookie, readSessionToken } from './identity.ts';
import { rejectIfReadOnly } from './readonly.ts';
import { rejectIfGuestPersist } from './guest.ts';
import type { AuthService, Identity } from '../auth/service.ts';
import type { UserRole } from '../../../../packages/sdk/src/index.ts';

export interface RouteContext {
  req: IncomingMessage;
  res: ServerResponse;
  params: Record<string, string>;
  query: URLSearchParams;
  url: URL;
  /** 已认证身份；仅 public 路由可能为 null */
  identity: Identity | null;
  /** 本次请求携带的会话票据（登出/吊销时需要） */
  token: string;
}

export type Handler = (ctx: RouteContext) => Promise<void> | void;

/** 默认策略：必须登录（任意角色）；public 才放行匿名；roles 进一步限角色 */
export interface RoutePolicy {
  public?: boolean;
  roles?: UserRole[];
}

export interface Router {
  get(path: string, handler: Handler, policy?: RoutePolicy): void;
  post(path: string, handler: Handler, policy?: RoutePolicy): void;
  /** 局部更新（如课时发布开关）。守卫按「非 GET/HEAD/OPTIONS 即写」判定，只读账号与游客一律被挡 */
  patch(path: string, handler: Handler, policy?: RoutePolicy): void;
  handle(req: IncomingMessage, res: ServerResponse): Promise<boolean>;
  routes(): string[];
}

export function createRouter(auth?: AuthService): Router {
  const table: Array<{ method: string; parts: string[]; handler: Handler; policy: RoutePolicy }> = [];
  const add = (method: string, path: string, handler: Handler, policy: RoutePolicy = {}): void => {
    table.push({ method, parts: path.split('/').filter(Boolean), handler, policy });
  };

  function guard(res: ServerResponse, identity: Identity | null, policy: RoutePolicy, method: string, pathname: string): boolean {
    if (policy.public) return true;
    if (!identity) {
      res.setHeader('Set-Cookie', clearSessionCookie());
      sendJson(res, 401, { error: 'unauthenticated', message: '会话缺失或已过期，请重新登录' });
      return false;
    }
    if (policy.roles && !policy.roles.includes(identity.role)) {
      sendJson(res, 403, {
        error: 'forbidden',
        message: '当前角色（' + identity.role + '）无权访问该接口',
        requiredRoles: policy.roles,
      });
      return false;
    }
    // 只读账号（游客）：规则本身在 http/readonly.ts，这里只留一个调用点
    if (rejectIfReadOnly(res, identity, method, pathname)) return false;
    // 游客试用：可写但只在试用沙箱内，正式库写入在这里按白名单拦下
    if (rejectIfGuestPersist(res, identity, method, pathname)) return false;
    return true;
  }

  return {
    get: (path, handler, policy) => add('GET', path, handler, policy),
    post: (path, handler, policy) => add('POST', path, handler, policy),
    patch: (path, handler, policy) => add('PATCH', path, handler, policy),
    routes: () => table.map((r) => r.method + ' /' + r.parts.join('/')),
    async handle(req, res) {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const parts = url.pathname.split('/').filter(Boolean);
      for (const route of table) {
        if (route.method !== (req.method ?? 'GET')) continue;
        if (route.parts.length !== parts.length) continue;
        const params: Record<string, string> = {};
        let matched = true;
        route.parts.forEach((part, i) => {
          const actual = parts[i] ?? '';
          if (part.startsWith(':')) params[part.slice(1)] = decodeURIComponent(actual);
          else if (part !== actual) matched = false;
        });
        if (!matched) continue;
        const token = auth ? readSessionToken(req) : '';
        const resolved = auth ? auth.resolve(token) : null;
        const identity = resolved?.identity ?? null;
        if (!guard(res, identity, route.policy, req.method ?? 'GET', url.pathname)) return true;
        if (resolved) res.setHeader('X-SuperEdu-User', resolved.identity.userId);
        await route.handler({ req, res, params, query: url.searchParams, url, identity, token });
        return true;
      }
      return false;
    },
  };
}