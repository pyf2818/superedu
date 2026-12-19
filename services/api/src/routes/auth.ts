/**
 * 认证路由：登录 / 注册 / 游客试用 / 登出 / 当前身份 / 本人在线会话。
 * 匿名入口有三个：login（口令）、register（自助注册）、guest（游客试用）。
 * 口径：
 *  - 登录失败统一措辞，不区分「账号不存在」与「口令错误」；注册的「账号已占用」是例外（否则用户无法自救）。
 *  - 游客会话只在内存里，登出只收会话；工作区里的产物与资料保留在正式库。
 *  - 本机试点默认开放注册；SUPEREDU_AUTH_REGISTER=off 关闭，部署前必须确认。
 */
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { clearSessionCookie, sessionCookie } from '../http/identity.ts';
import { secureOf } from '../http/tls.ts';
import type { AuthService } from '../auth/service.ts';
import type { AuditStore } from '../audit/store.ts';
import type { UserRole } from '../../../../packages/sdk/src/index.ts';
import { loadPrefs, savePrefs } from './settings-prefs.ts';
import {
  ACCOUNT_RE, PASSWORD_MAX, PASSWORD_MIN, REGISTERABLE_ROLES,
  createRegisterLimiter, orgForRole, registerEnabled, validateRegistration, registrationProfile,
} from '../auth/register.ts';

/** 登录失败统一措辞：不区分「账号不存在」与「口令错误」 */
const BAD_CREDENTIALS = '账号或口令不正确';

export interface AuthRouteOptions {
  env?: Record<string, string | undefined>;
  workspaceRoot?: string;
  /** 游客登出时回调：清掉这个游客留在内存里的会话前文（游客前文不落盘，登出即清） */
  onLogout?: (userId: string) => void;
}

function clientIp(headers: Record<string, unknown>, fallback: string): string {
  const raw = headers['x-forwarded-for'];
  const text = Array.isArray(raw) ? String(raw[0]) : String(raw ?? '');
  return (text.split(',')[0] || fallback).trim();
}

export function registerAuthRoutes(router: Router, auth: AuthService, audit: AuditStore, opts: AuthRouteOptions = {}): void {
  const registerOpen = registerEnabled(opts.env ?? process.env);
  const limiter = createRegisterLimiter();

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
    res.setHeader('Set-Cookie', sessionCookie(outcome.token, outcome.expiresAt, secureOf(req)));
    audit.record({
      actor: { id: outcome.identity.userId, role: outcome.identity.role, name: outcome.identity.name },
      action: 'auth.login',
      target: outcome.identity.account,
      outcome: 'ok',
      detail: { expiresAt: outcome.expiresAt, userAgent: ua },
    });
    sendJson(res, 200, { user: outcome.identity, expiresAt: outcome.expiresAt });
  }, { public: true });

  // 自助注册：校验 → 落库 → 直接签发会话（用户不用再手打一遍口令）
  router.post('/api/v1/auth/register', async ({ req, res }) => {
    if (!registerOpen) {
      sendJson(res, 403, { error: 'register_closed', message: '本机未开放自助注册，请联系管理员开通账号' });
      return;
    }
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const ip = clientIp(req.headers as Record<string, unknown>, String(req.socket.remoteAddress ?? 'local'));
    const gate = limiter.hit(ip);
    if (!gate.allowed) {
      sendJson(res, 429, { error: 'too_many_registrations', message: '注册过于频繁，请稍后再试', retryAfter: gate.retryAfter });
      return;
    }
    const checked = validateRegistration({
      account: asString(body.account),
      password: asString(body.password),
      name: asString(body.name),
      role: asString(body.role, 'student'),
      profile: body.profile,
    });
    if (!checked.ok) {
      sendJson(res, 400, { error: checked.error, message: checked.message });
      return;
    }
    const ua = String(req.headers['user-agent'] ?? '').slice(0, 120);
    const org = orgForRole(checked.role);
    const outcome = auth.createAccount({
      account: checked.account, password: checked.password, name: checked.name,
      role: checked.role, orgId: org.orgId, orgName: org.orgName, userAgent: ua,
    });
    if (!outcome.ok) {
      audit.record({
        actor: { id: 'anonymous', role: 'anonymous', name: checked.account },
        action: 'auth.register', target: checked.account, outcome: 'denied',
        detail: { reason: outcome.reason },
      });
      sendJson(res, 409, { error: 'account_taken', message: '该账号已被占用，换一个试试' });
      return;
    }
    res.setHeader('Set-Cookie', sessionCookie(outcome.token, outcome.expiresAt, secureOf(req)));
    const root = opts.workspaceRoot ?? process.env.SUPEREDU_WORKSPACE ?? process.cwd();
    const role = checked.role === 'student' ? 'student' as const : 'teacher' as const;
    const prefs = loadPrefs(root, role, outcome.identity.userId);
    savePrefs(root, role, { ...prefs, profile: registrationProfile(body.profile) }, outcome.identity.userId);
    audit.record({
      actor: { id: outcome.identity.userId, role: outcome.identity.role, name: outcome.identity.name },
      action: 'auth.register', target: outcome.identity.account, outcome: 'ok',
      detail: { role: checked.role, orgName: org.orgName, expiresAt: outcome.expiresAt },
    });
    sendJson(res, 201, { user: outcome.identity, expiresAt: outcome.expiresAt });
  }, { public: true });

  // 游客快速查看：不校验口令、不建正式账号，只发一个 2 小时内存会话 + 独立试用沙箱
  router.post('/api/v1/auth/guest', async ({ req, res }) => {
    let body: Record<string, unknown> = {};
    try {
      body = await readBody(req);
    } catch {
      body = {};
    }
    const wanted = asString(body.role, 'teacher');
    if (wanted !== 'teacher' && wanted !== 'student') {
      // 不静默降级：想要管理端身份就该被明确拒绝，而不是悄悄变成教师去逛一圈
      sendJson(res, 400, { error: 'bad_role', message: '游客入口只支持教师或学生身份' });
      return;
    }
    const role: UserRole = wanted;
    const ua = String(req.headers['user-agent'] ?? '').slice(0, 120);
    const outcome = auth.guestLogin({ role, userAgent: ua });
    if (!outcome.ok) {
      sendJson(res, 500, { error: 'guest_unavailable', message: '游客会话签发失败，请稍后再试' });
      return;
    }
    res.setHeader('Set-Cookie', sessionCookie(outcome.token, outcome.expiresAt, secureOf(req)));
    audit.record({
      actor: { id: outcome.identity.userId, role: outcome.identity.role, name: outcome.identity.name },
      action: 'auth.guest', target: outcome.identity.account, outcome: 'ok',
      detail: { expiresAt: outcome.expiresAt, userAgent: ua, persisted: true, workspace: outcome.identity.userId },
    });
    sendJson(res, 201, { user: outcome.identity, expiresAt: outcome.expiresAt, trial: false });
  }, { public: true });

  // 注册口径对外可见：前端提示与后端校验读同一份常量，避免「页面说 4 位、后端要 8 位」
  router.get('/api/v1/auth/policy', ({ res }) => {
    sendJson(res, 200, {
      registerOpen,
      roles: REGISTERABLE_ROLES,
      accountPattern: ACCOUNT_RE.source,
      passwordMin: PASSWORD_MIN,
      passwordMax: PASSWORD_MAX,
      guestAvailable: true,
      note: '游客试用可写：产物与资料保存在游客自己的工作区，登出或重启都不会清空。',
    });
  }, { public: true });

  // 登出幂等：票据已过期或本来就没有，也返回 200，避免前端卡在「登出失败」状态
  router.post('/api/v1/auth/logout', ({ req, res, identity, token }) => {
    const result = auth.logout(token);
    // 游客的会话前文只在内存里：登出就清掉，别让试用内容在进程里一直留着
    if (identity?.guest) opts.onLogout?.(identity.userId);
    res.setHeader('Set-Cookie', clearSessionCookie(secureOf(req)));
    sendJson(res, 200, { ok: true, revoked: result.revoked, trialCleared: false });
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
    if (identity.guest) {
      // 游客会话不落库，也就没有「其他设备上的会话」可列
      sendJson(res, 200, {
        items: [{ createdAt: Date.now(), expiresAt: Date.now(), lastSeenAt: Date.now(), userAgent: 'guest-trial', current: true }],
        note: '游客试用会话不落库，只保留当前这一个',
      });
      return;
    }
    sendJson(res, 200, { items: auth.sessionsOf(identity.userId, token) });
  });

  router.post('/api/v1/auth/logout-all', async ({ req, res, identity, token }) => {
    if (!identity) {
      sendJson(res, 401, { error: 'unauthenticated', message: '请先登录' });
      return;
    }
    if (identity.guest) {
      const result = auth.logout(token);
      opts.onLogout?.(identity.userId);
      res.setHeader('Set-Cookie', clearSessionCookie(secureOf(req)));
      sendJson(res, 200, { ok: true, revoked: result.revoked ? 1 : 0, keepCurrent: false });
      return;
    }
    const body = await readBody(req).catch(() => ({} as Record<string, unknown>));
    const keepCurrent = body.keepCurrent !== false;
    const revoked = auth.revokeAll(identity.userId, keepCurrent ? token : undefined);
    if (!keepCurrent) res.setHeader('Set-Cookie', clearSessionCookie(secureOf(req)));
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