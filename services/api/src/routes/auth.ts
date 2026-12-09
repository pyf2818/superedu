/**
 * 认证路由：登录 / 登出 / 当前身份 / 本人在线会话。
 * 只有一个匿名入口（login）；logout 幂等（票据过期也返回 200 并清 Cookie）；
 * 不提供账号枚举接口——登录页的演示账号写在前端常量里，服务端不吐账号清单。
 */
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { clearSessionCookie, sessionCookie } from '../http/identity.ts';
import type { AuthService } from '../auth/service.ts';
import type { AuditStore } from '../audit/store.ts';

/** 登录失败统一措辞：不区分「账号不存在」与「口令错误」 */
const BAD_CREDENTIALS = '账号或口令不正确';

export function registerAuthRoutes(router: Router, auth: AuthService, audit: AuditStore): void {
  router.post('/api/v1/auth/login', async ({ req, res }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const account = asString(body.account).trim();
    const password = asString(body.password);
    if (!account || !password) {
      sendJson(res, 400, { error: 'credentials_required', message: '请填写账号与口令' });
      return;
    }
    const ua = String(req.headers['user-agent'] ?? '').slice(0, 120);
    const outcome = auth.login({ account, password, userAgent: ua });
    if (!outcome.ok) {
      // 失败尝试也留痕：只记账号，不记口令
      audit.record({
        actor: { id: 'anonymous', role: 'anonymous', name: account },
        action: 'auth.login',
        target: account,
        outcome: 'denied',
        detail: { reason: outcome.reason },
      });
      if (outcome.reason === 'locked') {
        const retryAfter = Math.max(1, Math.ceil(((outcome.lockedUntil ?? Date.now()) - Date.now()) / 1000));
        sendJson(res, 429, {
          error: 'locked',
          message: '连续失败次数过多，账号已临时锁定，请 ' + retryAfter + ' 秒后重试',
          retryAfter,
        });
        return;
      }
      if (outcome.reason === 'disabled') {
        sendJson(res, 403, { error: 'disabled', message: '账号已停用，请联系管理员' });
        return;
      }
      sendJson(res, 401, { error: 'invalid_credentials', message: BAD_CREDENTIALS });
      return;
    }
    res.setHeader('Set-Cookie', sessionCookie(outcome.token, outcome.expiresAt));
    audit.record({
      actor: { id: outcome.identity.userId, role: outcome.identity.role, name: outcome.identity.name },
      action: 'auth.login',
      target: outcome.identity.account,
      outcome: 'ok',
      detail: { expiresAt: outcome.expiresAt, userAgent: ua },
    });
    sendJson(res, 200, { user: outcome.identity, expiresAt: outcome.expiresAt });
  }, { public: true });

  // 登出幂等：票据已过期或本来就没有，也返回 200，避免前端卡在「登出失败」状态
  router.post('/api/v1/auth/logout', ({ res, token }) => {
    const revoked = auth.logout(token);
    res.setHeader('Set-Cookie', clearSessionCookie());
    sendJson(res, 200, { ok: true, revoked });
  }, { public: true });

  router.get('/api/v1/auth/me', ({ res, identity }) => {
    if (!identity) {
      sendJson(res, 401, { error: 'unauthenticated', message: '会话缺失或已过期，请重新登录' });
      return;
    }
    sendJson(res, 200, { user: identity });
  });

  router.get('/api/v1/auth/sessions', ({ res, identity, token }) => {
    if (!identity) {
      sendJson(res, 401, { error: 'unauthenticated', message: '请先登录' });
      return;
    }
    sendJson(res, 200, { items: auth.sessionsOf(identity.userId, token) });
  });

  router.post('/api/v1/auth/logout-all', async ({ req, res, identity, token }) => {
    if (!identity) {
      sendJson(res, 401, { error: 'unauthenticated', message: '请先登录' });
      return;
    }
    const body = await readBody(req).catch(() => ({} as Record<string, unknown>));
    const keepCurrent = body.keepCurrent !== false;
    const revoked = auth.revokeAll(identity.userId, keepCurrent ? token : undefined);
    if (!keepCurrent) res.setHeader('Set-Cookie', clearSessionCookie());
    audit.record({
      actor: { id: identity.userId, role: identity.role, name: identity.name },
      action: 'auth.logoutAll',
      target: identity.userId,
      outcome: 'ok',
      detail: { revoked, keepCurrent },
    });
    sendJson(res, 200, { ok: true, revoked, keepCurrent });
  });
}