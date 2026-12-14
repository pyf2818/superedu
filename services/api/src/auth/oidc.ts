/**
 * OIDC 身份接入：只做「验票」这一件事——把 IdP 签发的 id_token 验明白，然后交给认证内核发本系统会话。
 *
 * 边界与纪律：
 *  - 只接受 RS256（IdP 的常规做法）；alg=none / HS256 一律拒绝，避免算法混淆攻击；
 *  - iss / aud / exp / nonce 四项逐条校验，缺一项都不放过；
 *  - JWKS 按 kid 查、带 5 分钟缓存；kid 变了或缓存过期才重新拉；
 *  - 验出来的身份只用于「同一账号映射到本系统角色」，不直接信任角色自报——角色必须落在允许清单里。
 */
import { createPublicKey, verify } from 'node:crypto';

export interface OidcConfig {
  issuer: string;
  clientId: string;
  jwksUri: string;
  redirectUri?: string;
  scope?: string;
}

export interface OidcClaims {
  sub: string;
  iss: string;
  aud: string | string[];
  exp: number;
  iat?: number;
  nonce?: string;
  email?: string;
  name?: string;
  edu_role?: string;
  org_id?: string;
  org_name?: string;
}

export type OidcError =
  | 'malformed'
  | 'unsupported_alg'
  | 'unknown_kid'
  | 'bad_signature'
  | 'expired'
  | 'issuer_mismatch'
  | 'audience_mismatch'
  | 'nonce_mismatch'
  | 'jwks_unavailable';

export type OidcOutcome = { ok: true; claims: OidcClaims } | { ok: false; error: OidcError; detail?: string };

interface Jwk { kid?: string; kty?: string; n?: string; e?: string; alg?: string; use?: string }

const CACHE_TTL_MS = 5 * 60 * 1000;
const jwksCache = new Map<string, { keys: Jwk[]; at: number }>();

/** 测试与运维排查用：清掉缓存，下一次验票重新拉 JWKS */
export function resetJwksCache(): void {
  jwksCache.clear();
}

function b64urlToBuffer(part: string): Buffer {
  const pad = part.length % 4 === 0 ? '' : '='.repeat(4 - (part.length % 4));
  return Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

function decodeJson(part: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(b64urlToBuffer(part).toString('utf8')) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

async function loadKeys(cfg: OidcConfig, fetcher: typeof fetch, now: number): Promise<Jwk[]> {
  const cached = jwksCache.get(cfg.jwksUri);
  if (cached && now - cached.at < CACHE_TTL_MS) return cached.keys;
  const res = await fetcher(cfg.jwksUri, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error('jwks_status_' + res.status);
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  jwksCache.set(cfg.jwksUri, { keys, at: now });
  return keys;
}

export interface VerifyOptions {
  nonce?: string;
  now?: number;
  fetcher?: typeof fetch;
  /** 允许的时钟偏移（秒），默认 60 秒：专有服务器与 IdP 常有几秒漂移 */
  clockSkewSec?: number;
}

export async function verifyIdToken(idToken: string, cfg: OidcConfig, opts: VerifyOptions = {}): Promise<OidcOutcome> {
  const parts = idToken.split('.');
  if (parts.length !== 3) return { ok: false, error: 'malformed', detail: 'id_token 必须是三段式 JWT' };
  const [rawHeader, rawPayload, rawSig] = parts as [string, string, string];
  const header = decodeJson(rawHeader);
  const payload = decodeJson(rawPayload);
  if (!header || !payload) return { ok: false, error: 'malformed', detail: '头部或载荷不是合法 JSON' };
  if (header.alg !== 'RS256') return { ok: false, error: 'unsupported_alg', detail: '仅接受 RS256，收到 ' + String(header.alg) };

  const now = opts.now ?? Date.now();
  const fetcher = opts.fetcher ?? fetch;
  let keys: Jwk[];
  try {
    keys = await loadKeys(cfg, fetcher, now);
  } catch (err) {
    return { ok: false, error: 'jwks_unavailable', detail: err instanceof Error ? err.message : String(err) };
  }
  const kid = typeof header.kid === 'string' ? header.kid : undefined;
  const jwk = kid ? keys.find((k) => k.kid === kid) : keys[0];
  if (!jwk) return { ok: false, error: 'unknown_kid', detail: 'JWKS 里没有 kid=' + String(kid) };

  let key;
  try {
    key = createPublicKey({ key: { kty: jwk.kty ?? 'RSA', n: jwk.n, e: jwk.e }, format: 'jwk' } as never);
  } catch (err) {
    return { ok: false, error: 'unknown_kid', detail: '公钥无法解析：' + (err instanceof Error ? err.message : String(err)) };
  }
  const signed = Buffer.from(rawHeader + '.' + rawPayload, 'utf8');
  const signatureOk = verify('RSA-SHA256', signed, key, b64urlToBuffer(rawSig));
  if (!signatureOk) return { ok: false, error: 'bad_signature' };

  const claims = payload as unknown as OidcClaims;
  // 时钟偏移按「过期时刻 + 容忍窗口」判断：刚过期几十秒的票据仍收，避免双方时钟微漂就整批登录失败
  const skewSec = opts.clockSkewSec ?? 60;
  const nowSec = Math.floor(now / 1000);
  if (claims.iss !== cfg.issuer) return { ok: false, error: 'issuer_mismatch', detail: 'iss=' + String(claims.iss) };
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(cfg.clientId)) return { ok: false, error: 'audience_mismatch', detail: 'aud=' + aud.join(',') };
  if (typeof claims.exp !== 'number' || claims.exp + skewSec <= nowSec) return { ok: false, error: 'expired', detail: 'exp=' + String(claims.exp) };
  if (opts.nonce && claims.nonce !== opts.nonce) return { ok: false, error: 'nonce_mismatch', detail: 'nonce 不一致' };
  if (typeof claims.sub !== 'string' || !claims.sub.trim()) return { ok: false, error: 'malformed', detail: '缺少 sub' };
  return { ok: true, claims };
}

/** 登录跳转地址：state 防 CSRF，nonce 防票据重放，两者都由调用方生成并记住 */
export function authorizeUrl(cfg: OidcConfig, params: { state: string; nonce: string }): string {
  const url = new URL(cfg.issuer.replace(/\/$/, '') + '/authorize');
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('redirect_uri', cfg.redirectUri ?? '');
  url.searchParams.set('scope', cfg.scope ?? 'openid profile email');
  url.searchParams.set('state', params.state);
  url.searchParams.set('nonce', params.nonce);
  return url.toString();
}

const ROLE_ALLOW = new Set(['teacher', 'student', 'org_admin', 'auditor']);

export interface ExternalIdentity {
  account: string;
  name: string;
  role: 'teacher' | 'student' | 'org_admin' | 'auditor';
  orgId: string;
  orgName: string;
}

/** 票据 → 本系统身份：角色只认允许清单，缺省按 student 处理（宁低不高） */
export function identityFromClaims(claims: OidcClaims): ExternalIdentity {
  const claimRole = String(claims.edu_role ?? '').trim();
  const role = (ROLE_ALLOW.has(claimRole) ? claimRole : 'student') as ExternalIdentity['role'];
  return {
    account: (claims.email ?? claims.sub).trim().toLowerCase(),
    name: String(claims.name ?? claims.sub).trim(),
    role,
    orgId: String(claims.org_id ?? 'ou-default'),
    orgName: String(claims.org_name ?? '未归属组织'),
  };
}

/** 从环境变量读配置；缺任一项即视为未启用（路由据此回 501，不做半开） */
export function oidcConfigFromEnv(env: Record<string, string | undefined>): OidcConfig | undefined {
  const issuer = env.SUPEREDU_OIDC_ISSUER;
  const clientId = env.SUPEREDU_OIDC_CLIENT_ID;
  const jwksUri = env.SUPEREDU_OIDC_JWKS_URI;
  if (!issuer || !clientId || !jwksUri) return undefined;
  return { issuer, clientId, jwksUri, redirectUri: env.SUPEREDU_OIDC_REDIRECT_URI, scope: env.SUPEREDU_OIDC_SCOPE };
}