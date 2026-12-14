/**
 * OIDC 接入验证：本地起一个最小 IdP（自签 RSA 密钥 + JWKS 端点），把「验票」与「票据换会话」全链路跑通。
 *
 * 为什么不用真的学校 IdP：真正的 CAS/OIDC 需要运维方给 client_id 与回调白名单，
 * 属于外部依赖。这里用自签密钥把协议行为固化下来——等对接那天只需填环境变量，代码路径已经验证过。
 *
 * 覆盖：正票通过、iss/aud/exp/nonce 不一致、签名伪造、alg=none、未知 kid、时钟偏移、JWKS 缓存、
 *       票据身份 → 本地账号 → 会话、外部账号不能用口令登、停用账号拒绝。
 */
import { createServer } from 'node:http';
import { Buffer } from 'node:buffer';
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { authorizeUrl, identityFromClaims, oidcConfigFromEnv, resetJwksCache, verifyIdToken } from '../services/api/src/auth/oidc.ts';
import { createAuthService } from '../services/api/src/auth/service.ts';
import { createAuthStore } from '../services/api/src/auth/store.ts';

let pass = 0;
let fail = 0;
function ok(name, cond, extra = '') {
  if (cond) {
    pass += 1;
    console.log('  ✓ ' + name);
  } else {
    fail += 1;
    console.log('  ✗ ' + name + (extra ? '  → ' + extra : ''));
  }
}

const ISSUER = 'https://idp.school.local';
const CLIENT = 'superedu-web';
const b64u = (input) => Buffer.from(input).toString('base64url');

function makeSigner() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  return {
    privateKey,
    publicKey,
    jwks: { keys: [{ ...jwk, kid: 'k-1', alg: 'RS256', use: 'sig' }] },
  };
}

function mint(payload, signer, opts = {}) {
  const alg = opts.alg ?? 'RS256';
  const kid = opts.kid ?? 'k-1';
  const data = b64u(JSON.stringify({ alg, typ: 'JWT', kid })) + '.' + b64u(JSON.stringify(payload));
  if (alg === 'none') return data + '.';
  const key = opts.key ?? signer.privateKey;
  return data + '.' + sign('RSA-SHA256', Buffer.from(data), key).toString('base64url');
}

function claims(over = {}) {
  const now = Math.floor(Date.now() / 1000);
  return { sub: 'staff-9001', iss: ISSUER, aud: CLIENT, exp: now + 300, iat: now, nonce: 'n-abc', edu_role: 'teacher', email: 'wang.teacher@school.local', name: '王老师', org_id: 'ou-major-soft', org_name: '信息工程学院 · 软件技术', ...over };
}

const good = makeSigner();
const rogue = makeSigner();
let jwksHits = 0;

const server = createServer((req, res) => {
  if (req.url === '/jwks') {
    jwksHits += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(good.jwks));
    return;
  }
  res.writeHead(404).end('no');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const jwksUri = 'http://127.0.0.1:' + server.address().port + '/jwks';
const cfg = { issuer: ISSUER, clientId: CLIENT, jwksUri, redirectUri: 'http://localhost:5173/auth/callback' };

console.log('\n[1] 协议验票');
resetJwksCache();
jwksHits = 0;

const goodToken = mint(claims(), good);
const r1 = await verifyIdToken(goodToken, cfg, { nonce: 'n-abc' });
ok('合法票据通过并解出 sub', r1.ok && r1.claims.sub === 'staff-9001', JSON.stringify(r1));
const afterFirst = jwksHits;
ok('首次验票拉取 JWKS 一次', afterFirst === 1, 'hits=' + afterFirst);

const r2 = await verifyIdToken(goodToken, cfg, { nonce: 'n-abc' });
ok('二次验票走缓存不再拉 JWKS', r2.ok && jwksHits === 1, 'hits=' + jwksHits);

const rIss = await verifyIdToken(mint(claims({ iss: 'https://evil.local' }), good), cfg, { nonce: 'n-abc' });
ok('iss 不符被拒', !rIss.ok && rIss.error === 'issuer_mismatch', JSON.stringify(rIss));

const rAud = await verifyIdToken(mint(claims({ aud: 'other-app' }), good), cfg, { nonce: 'n-abc' });
ok('aud 不符被拒', !rAud.ok && rAud.error === 'audience_mismatch', JSON.stringify(rAud));

const rAudArr = await verifyIdToken(mint(claims({ aud: ['x', CLIENT] }), good), cfg, { nonce: 'n-abc' });
ok('aud 为数组且含本客户端时通过', rAudArr.ok, JSON.stringify(rAudArr));

const rExp = await verifyIdToken(mint(claims({ exp: Math.floor(Date.now() / 1000) - 300 }), good), cfg, { nonce: 'n-abc' });
ok('过期票据被拒', !rExp.ok && rExp.error === 'expired', JSON.stringify(rExp));

const rSkew = await verifyIdToken(mint(claims({ exp: Math.floor(Date.now() / 1000) - 20 }), good), cfg, { nonce: 'n-abc' });
ok('60 秒时钟偏移内仍放行', rSkew.ok, JSON.stringify(rSkew));

const rNonce = await verifyIdToken(goodToken, cfg, { nonce: 'n-其他' });
ok('nonce 不一致被拒', !rNonce.ok && rNonce.error === 'nonce_mismatch', JSON.stringify(rNonce));

const rSig = await verifyIdToken(mint(claims(), rogue), cfg, { nonce: 'n-abc' });
ok('同一 kid 换钥伪造签名被拒', !rSig.ok && rSig.error === 'bad_signature', JSON.stringify(rSig));

const rNone = await verifyIdToken(mint(claims(), good, { alg: 'none' }), cfg, { nonce: 'n-abc' });
ok('alg=none 被拒', !rNone.ok && rNone.error === 'unsupported_alg', JSON.stringify(rNone));

const rKid = await verifyIdToken(mint(claims(), good, { kid: 'k-404' }), cfg, { nonce: 'n-abc' });
ok('未知 kid 被拒', !rKid.ok && rKid.error === 'unknown_kid', JSON.stringify(rKid));

const rBad = await verifyIdToken('not-a-jwt', cfg);
ok('非 JWT 输入被拒', !rBad.ok && rBad.error === 'malformed', JSON.stringify(rBad));

const rDead = await verifyIdToken(goodToken, { ...cfg, jwksUri: 'http://127.0.0.1:1/jwks' });
ok('JWKS 不可达时拒绝而非放行', !rDead.ok && rDead.error === 'jwks_unavailable', JSON.stringify(rDead));

console.log('\n[2] 票据身份映射');
ok('edu_role=teacher 直通', identityFromClaims(claims()).role === 'teacher');
ok('edu_role=org_admin 直通', identityFromClaims(claims({ edu_role: 'org_admin' })).role === 'org_admin');
ok('未知名角色降级为 student', identityFromClaims(claims({ edu_role: 'root' })).role === 'student');
ok('缺 role 声明降级为 student', identityFromClaims(claims({ edu_role: undefined })).role === 'student');
ok('账号优先取 email 并小写', identityFromClaims(claims()).account === 'wang.teacher@school.local');

console.log('\n[3] 登录跳转地址');
const url = new URL(authorizeUrl(cfg, { state: 's-1', nonce: 'n-1' }));
ok('带 state / nonce / scope', url.searchParams.get('state') === 's-1' && url.searchParams.get('nonce') === 'n-1' && url.searchParams.get('scope').includes('openid'));
ok('带 client_id 与回调地址', url.searchParams.get('client_id') === CLIENT && url.searchParams.get('redirect_uri') === cfg.redirectUri);

console.log('\n[4] 票据换本系统会话');
const dir = mkdtempSync(join(tmpdir(), 'oidc-test-'));
const store = createAuthStore(join(dir, 'auth.json'));
const auth = createAuthService(store, { now: () => Date.now() });
const ident = identityFromClaims(claims());
const first = auth.loginExternal({ identity: ident, userAgent: 'oidc-test' });
ok('首次外部登录签发会话', first.ok && Boolean(first.token), JSON.stringify(first));
ok('身份字段按票据落库', first.ok && first.identity.name === '王老师' && first.identity.orgId === 'ou-major-soft');
const resolved = first.ok ? auth.resolve(first.token) : null;
ok('会话可被解析成同一身份', Boolean(resolved) && resolved.identity.userId === first.identity.userId);

const second = auth.loginExternal({ identity: ident, userAgent: 'oidc-test' });
ok('二次登录复用同一账号', second.ok && first.ok && second.identity.userId === first.identity.userId, JSON.stringify(second));
ok('两枚票据共存且都在会话清单里', auth.sessionsOf(second.ok ? second.identity.userId : '').length === 2);

const pwdTry = auth.login({ account: ident.account, password: 'anything' });
ok('外部账号不能用口令登录', pwdTry.ok === false && pwdTry.reason === 'invalid_credentials', JSON.stringify(pwdTry));

// 老账号（种子教师）走 IdP：角色以本地目录为准，不被票据改写成 student
const seedFirst = auth.loginExternal({ identity: { ...ident, account: 'zhang.teacher', name: '张老师', role: 'student' } });
ok('既有账号角色仍按本地目录', seedFirst.ok && seedFirst.identity.role === 'teacher', JSON.stringify(seedFirst));

const target = store.state.users.find((u) => u.account === ident.account);
if (target) target.status = 'disabled';
const blocked = auth.loginExternal({ identity: ident });
ok('停用账号走 IdP 也被拒', blocked.ok === false && blocked.reason === 'disabled', JSON.stringify(blocked));
ok('停用后旧会话立即失效', auth.resolve(second.ok ? second.token : '') === null);

console.log('\n[5] 环境变量装配');
ok('缺变量视为未启用', oidcConfigFromEnv({}) === undefined);
ok('三项齐全即可用', oidcConfigFromEnv({ SUPEREDU_OIDC_ISSUER: ISSUER, SUPEREDU_OIDC_CLIENT_ID: CLIENT, SUPEREDU_OIDC_JWKS_URI: jwksUri })?.clientId === CLIENT);

console.log('\n[6] 路由层端到端（真 http 服务）');
{
  const { createApp } = await import('../services/api/src/app.ts');
  const root = mkdtempSync(join(tmpdir(), 'oidc-app-'));
  const app = createApp({
    dataDir: join(root, 'data'),
    workspaceRoot: root,
    env: { SUPEREDU_OIDC_ISSUER: ISSUER, SUPEREDU_OIDC_CLIENT_ID: CLIENT, SUPEREDU_OIDC_JWKS_URI: jwksUri, SUPEREDU_OIDC_REDIRECT_URI: cfg.redirectUri },
  });
  const apiServer = createServer((req, res) => {
    app.router.handle(req, res).catch(() => res.writeHead(500).end('boom'));
  });
  await new Promise((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
  const api = 'http://127.0.0.1:' + apiServer.address().port + '/api/v1';
  const post = (path, body) =>
    fetch(api + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  const status = await fetch(api + '/auth/oidc/status').then((r) => r.json());
  ok('配置齐全时状态为已启用', status.enabled === true && status.issuer === ISSUER, JSON.stringify(status));

  const startRes = await post('/auth/oidc/start', { state: 'st-1', nonce: 'n-abc' });
  const start = await startRes.json();
  ok('start 返回带 state 的跳转地址', startRes.status === 200 && start.url.includes('state=st-1'), JSON.stringify(start));

  const badRes = await post('/auth/oidc/callback', { idToken: mint(claims(), rogue), nonce: 'n-abc' });
  ok('伪造票据回调 401', badRes.status === 401 && (await badRes.json()).error === 'bad_signature');

  const okRes = await post('/auth/oidc/callback', { idToken: goodToken, nonce: 'n-abc' });
  const okBody = await okRes.json();
  const cookie = (okRes.headers.get('set-cookie') ?? '').split(';')[0];
  ok('合法票据回调建会话并下发 Cookie', okRes.status === 200 && Boolean(cookie) && okBody.user.name === '王老师', JSON.stringify(okBody));

  const me = await fetch(api + '/auth/me', { headers: { cookie } }).then((r) => r.json());
  ok('用该 Cookie 访问 /auth/me 得到同一身份', me.user?.account === 'wang.teacher@school.local' && me.user?.role === 'teacher', JSON.stringify(me));

  const noCookieMe = await fetch(api + '/auth/me');
  ok('无 Cookie 访问 /auth/me 仍 401', noCookieMe.status === 401);

  apiServer.close();
  rmSync(root, { recursive: true, force: true });

  const bareRoot = mkdtempSync(join(tmpdir(), 'oidc-bare-'));
  const bare = createApp({ dataDir: join(bareRoot, 'data'), workspaceRoot: bareRoot, env: {} });
  const bareServer = createServer((req, res) => {
    bare.router.handle(req, res).catch(() => res.writeHead(500).end('boom'));
  });
  await new Promise((resolve) => bareServer.listen(0, '127.0.0.1', resolve));
  const bareApi = 'http://127.0.0.1:' + bareServer.address().port + '/api/v1';
  const bareStatus = await fetch(bareApi + '/auth/oidc/status').then((r) => r.json());
  ok('未配置时状态为未启用', bareStatus.enabled === false);
  const bareCb = await fetch(bareApi + '/auth/oidc/callback', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken: goodToken, nonce: 'n-abc' }),
  });
  ok('未配置时回调 501（不开旁路）', bareCb.status === 501);
  bareServer.close();
  rmSync(bareRoot, { recursive: true, force: true });
}

server.close();
rmSync(dir, { recursive: true, force: true });
// 保持引用，避免未使用告警
void createPrivateKey;
void createPublicKey;

console.log('\n结果：' + pass + ' 项通过，' + fail + ' 项失败');
process.exit(fail === 0 ? 0 : 1);