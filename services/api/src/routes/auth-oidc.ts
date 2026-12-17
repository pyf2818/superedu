/**
 * 统一身份认证（OIDC）入口路由。
 *
 * 两个匿名接口，边界很窄：
 *  - POST /auth/oidc/start    → 给前端一个带 state/nonce 的跳转地址；
 *  - POST /auth/oidc/callback → 前端把 IdP 回跳拿到的 id_token 交上来，这里验签、换本系统会话。
 * 未配置 SUPEREDU_OIDC_* 三个环境变量时一律 501，不做「半开」——
 * 宁可明确说没接，也不留一条可能被绕过的登录旁路。
 */
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { sessionCookie } from '../http/identity.ts';
import { secureOf } from '../http/tls.ts';
import type { AuthService } from '../auth/service.ts';
import type { AuditStore } from '../audit/store.ts';
import { authorizeUrl, identityFromClaims, verifyIdToken, type OidcConfig, type OidcError } from '../auth/oidc.ts';

const ERROR_MESSAGE: Record<OidcError, string> = {
  malformed: '统一身份票据格式不正确',
  unsupported_alg: '统一身份票据签名算法不受支持',
  unknown_kid: '统一身份签名密钥不匹配，请稍后重试',
  bad_signature: '统一身份票据签名校验失败',
  expired: '统一身份票据已过期，请重新登录',
  issuer_mismatch: '统一身份签发方与本系统配置不一致',
  audience_mismatch: '统一身份票据不是签发给本系统的',
  nonce_mismatch: '登录请求校验失败，请重新发起登录',
  jwks_unavailable: '暂时无法获取统一身份公钥，请稍后重试',
};

export function registerOidcRoutes(router: Router, auth: AuthService, audit: AuditStore, cfg: OidcConfig | undefined): void {
  router.get('/api/v1/auth/oidc/status', ({ res }) => {
    // 只暴露「是否启用」与签发方，让登录页决定是否显示统一身份入口；不吐 client_secret 之类（本系统也不需要）
    sendJson(res, 200, { enabled: Boolean(cfg), issuer: cfg?.issuer ?? null });
  }, { public: true });

  router.post('/api/v1/auth/oidc/start', async ({ req, res }) => {
    if (!cfg) {
      sendJson(res, 501, { error: 'oidc_not_configured', message: '本部署尚未接入统一身份认证' });
      return;
    }
    const body = await readBody(req).catch(() => ({} as Record<string, unknown>));
    const state = asString(body.state).trim();
    const nonce = asString(body.nonce).trim();
    if (!state || !nonce) {
      sendJson(res, 400, { error: 'state_nonce_required', message: '请先生成登录请求的 state 与 nonce' });
      return;
    }
    sendJson(res, 200, { url: authorizeUrl(cfg, { state, nonce }), nonce });
  }, { public: true });

  router.post('/api/v1/auth/oidc/callback', async ({ req, res }) => {
    if (!cfg) {
      sendJson(res, 501, { error: 'oidc_not_configured', message: '本部署尚未接入统一身份认证' });
      return;
    }
    const body = await readBody(req).catch(() => ({} as Record<string, unknown>));
    const idToken = asString(body.idToken).trim();
    const nonce = asString(body.nonce).trim();
    if (!idToken || !nonce) {
      sendJson(res, 400, { error: 'id_token_required', message: '缺少 id_token 或 nonce' });
      return;
    }
    const verdict = await verifyIdToken(idToken, cfg, { nonce });
    if (!verdict.ok) {
      audit.record({
        actor: { id: 'anonymous', role: 'anonymous', name: 'oidc' },
        action: 'auth.oidc',
        target: cfg.issuer,
        outcome: 'denied',
        detail: { reason: verdict.error, detail: verdict.detail },
      });
      sendJson(res, 401, { error: verdict.error, message: ERROR_MESSAGE[verdict.error] });
      return;
    }
    const identity = identityFromClaims(verdict.claims);
    const ua = 'oidc:' + String(req.headers['user-agent'] ?? '').slice(0, 100);
    const outcome = auth.loginExternal({ identity, userAgent: ua });
    if (!outcome.ok) {
      audit.record({
        actor: { id: 'anonymous', role: 'anonymous', name: identity.account },
        action: 'auth.oidc',
        target: identity.account,
        outcome: 'denied',
        detail: { reason: outcome.reason },
      });
      sendJson(res, 401, { error: 'oidc_failed', message: '统一身份认证未通过' });
      return;
    }
    res.setHeader('Set-Cookie', sessionCookie(outcome.token, outcome.expiresAt, secureOf(req)));
    audit.record({
      actor: { id: outcome.identity.userId, role: outcome.identity.role, name: outcome.identity.name },
      action: 'auth.oidc',
      target: outcome.identity.account,
      outcome: 'ok',
      detail: { issuer: cfg.issuer, sub: verdict.claims.sub, expiresAt: outcome.expiresAt },
    });
    sendJson(res, 200, { user: outcome.identity, expiresAt: outcome.expiresAt });
  }, { public: true });
}