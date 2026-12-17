/** 身份入口：会话票据解析 + 「客户端声明必须与会话一致」的收口工具 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Identity } from '../auth/service.ts';
import type { UserRole } from '../../../../packages/sdk/src/index.ts';

export const SESSION_COOKIE = 'superedu_session';

/** 票据优先取 HttpOnly Cookie（浏览器），其次 Authorization: Bearer（脚本/集成方） */
export function readSessionToken(req: IncomingMessage): string {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  const raw = req.headers.cookie;
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) {
      try {
        return decodeURIComponent(rest.join('='));
      } catch {
        return '';
      }
    }
  }
  return '';
}

export function sessionCookie(token: string, expiresAt: number, secure = false): string {
  const maxAge = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
  return SESSION_COOKIE + '=' + encodeURIComponent(token)
    + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAge + (secure ? '; Secure' : '');
}

export function clearSessionCookie(secure = false): string {
  return SESSION_COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' + (secure ? '; Secure' : '');
}

export interface Scope {
  role: UserRole;
  ownerId: string;
  identity: Identity;
}

export type ScopeOutcome =
  | ({ ok: true } & Scope)
  | { ok: false; status: number; error: string; message: string; claimed?: string };

/**
 * 把「谁在操作」定死在会话上：
 *  - 客户端仍可带 role/ownerId（兼容旧前端与冒烟脚本），但必须与会话一致；
 *  - 不一致一律 403 identity_mismatch，并回带会话真实身份，便于排查而不暴露他人数据。
 */
export function resolveScope(
  identity: Identity | null | undefined,
  claimed: { role?: string | null; ownerId?: string | null } = {},
): ScopeOutcome {
  if (!identity) {
    return { ok: false, status: 401, error: 'unauthenticated', message: '请求缺少有效会话，请先登录' };
  }
  const role = (claimed.role ?? '').trim();
  const owner = (claimed.ownerId ?? '').trim();
  if (role && role !== identity.role) {
    return {
      ok: false, status: 403, error: 'identity_mismatch',
      message: '请求声明的 role 与会话身份不一致（当前会话角色：' + identity.role + '）',
      claimed: role,
    };
  }
  if (owner && owner !== identity.userId) {
    return {
      ok: false, status: 403, error: 'identity_mismatch',
      message: '请求声明的 ownerId 与会话身份不一致：只能操作本人数据',
      claimed: owner,
    };
  }
  return { ok: true, role: identity.role, ownerId: identity.userId, identity };
}

/** 业务层只区分教师侧/学生侧：管理与审计角色按教师侧处理，具体权限由角色策略另判 */
export function sideOf(role: UserRole): 'teacher' | 'student' {
  return role === 'student' ? 'student' : 'teacher';
}

export function sendScopeError(res: ServerResponse, outcome: { status: number; error: string; message: string }): void {
  const body = JSON.stringify({ error: outcome.error, message: outcome.message });
  res.writeHead(outcome.status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/** 路由常用组合：解析失败时直接写响应并返回 null，路由里只需 `if (!scope) return;` */
export function scopedOrReject(
  identity: Identity | null | undefined,
  res: ServerResponse,
  claimed: { role?: string | null; ownerId?: string | null } = {},
): Scope | null {
  const outcome = resolveScope(identity, claimed);
  if (outcome.ok) return outcome;
  sendScopeError(res, outcome);
  return null;
}