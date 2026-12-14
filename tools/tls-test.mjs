/**
 * HTTPS / 生产化自测：证书真的被用上、Cookie 真的带 Secure、HSTS 真的下发、
 * 证书只配一半真的启动失败、反代模式下 X-Forwarded-Proto 真的能决定 Secure。
 *
 * 断言口径：全部走真实 TLS 握手与真实 HTTP 头，不听实现自述。
 * 自签证书用本机 openssl 现场生成（找不到 openssl 就跳过用证书的那几项，并说明原因）。
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');

let pass = 0;
const fail = [];
const skip = [];
function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log('  ✓ ' + name + (detail ? '  — ' + detail : ''));
  } else {
    fail.push(name);
    console.log('  ✗ ' + name + (detail ? '  — ' + detail : ''));
  }
}

function call(url, { method = 'GET', headers = {}, body, ca } = {}) {
  return new Promise((resolvePromise, reject) => {
    const target = new URL(url);
    const lib = target.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = lib(
      {
        hostname: target.hostname,
        port: target.port,
        path: target.pathname + target.search,
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        ca,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolvePromise({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function waitUp(url, ca) {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await call(url + '/api/v1/health', { ca });
      if (res.status === 200) return true;
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

function startApi(env, port) {
  return spawn('node', ['services/api/src/server.ts'], {
    cwd: repoRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, SUPEREDU_PORT: String(port), ...env },
  });
}

const workRoot = mkdtempSync(join(tmpdir(), 'fxz-tls-'));
const openssl = process.env.SUPEREDU_OPENSSL || 'openssl';
const keyFile = join(workRoot, 'key.pem');
const certFile = join(workRoot, 'cert.pem');
const hasOpenssl = spawnSync(openssl, ['version'], { encoding: 'utf8' }).status === 0;
// Windows 上的 openssl 常常自带一份 cnf：不指过去就连 `req` 都跑不起来
const opensslConf = process.env.OPENSSL_CONF
  ?? ['D:/download/Anaconda/Library/ssl/openssl.cnf', 'C:/Program Files/Common Files/ssl/openssl.cnf'].find((p) => existsSync(p))
  ?? '';

console.log('\n[1] 证书准备');
if (hasOpenssl) {
  const gen = spawnSync(openssl, [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2',
    '-keyout', keyFile, '-out', certFile, '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost',
  ], {
    encoding: 'utf8',
    env: { ...process.env, ...(opensslConf ? { OPENSSL_CONF: opensslConf } : {}), ...(opensslConf ? { RANDFILE: join(workRoot, '.rnd') } : {}) },
  });
  check('自签证书已生成（含 SAN=127.0.0.1）', gen.status === 0 && existsSync(certFile) && readFileSync(certFile, 'utf8').includes('BEGIN CERTIFICATE'), gen.status === 0 ? certFile : String(gen.stderr).slice(0, 80));
} else {
  skip.push('HTTPS 相关断言（本机没有 openssl，无法自签证书）');
  console.log('  - 跳过：本机找不到 openssl（SUPEREDU_OPENSSL 可指定路径）');
}

console.log('\n[2] 只配一半证书必须启动失败');
const portHalf = 9100 + Math.floor(Math.random() * 60);
const half = startApi({ SUPEREDU_TLS_CERT_FILE: certFile }, portHalf);
const halfExit = await new Promise((r) => {
  const timer = setTimeout(() => r({ code: null, out: '' }), 8000);
  let out = '';
  half.stderr.on('data', (d) => { out += String(d); });
  half.stdout.on('data', (d) => { out += String(d); });
  half.on('exit', (code) => { clearTimeout(timer); r({ code, out }); });
});
half.kill();
check('缺私钥时进程直接退出（不静默降级）', halfExit.code !== null && halfExit.code !== 0, 'exit=' + halfExit.code);
check('退出原因写清「只配了一半」', /只配了一半/.test(halfExit.out), String(halfExit.out).split('\n').find((l) => l.includes('只配')) ?? '');

if (hasOpenssl) {
  console.log('\n[3] HTTPS 真链路：握手 → 健康检查 → 安全 Cookie → HSTS');
  const ca = readFileSync(certFile, 'utf8');
  const port = 9200 + Math.floor(Math.random() * 60);
  const api = startApi({ SUPEREDU_TLS_CERT_FILE: certFile, SUPEREDU_TLS_KEY_FILE: keyFile }, port);
  const base = 'https://127.0.0.1:' + port;
  const up = await waitUp(base, ca);
  check('用自签 CA 能完成 TLS 握手并访问接口', up, 'port=' + port);

  if (up) {
    const health = await call(base + '/api/v1/health', { ca });
    check('HTTPS 下健康检查 200', health.status === 200);
    check('下发 HSTS', String(health.headers['strict-transport-security'] ?? '').includes('max-age='), String(health.headers['strict-transport-security']));
    check('下发 nosniff 与 referrer-policy', health.headers['x-content-type-options'] === 'nosniff' && health.headers['referrer-policy'] === 'no-referrer');

    const login = await call(base + '/api/v1/auth/login', {
      method: 'POST', ca, body: JSON.stringify({ account: 'zhang.teacher', password: 'Teach@2026' }),
    });
    const cookie = String(login.headers['set-cookie'] ?? '');
    check('HTTPS 登录成功', login.status === 200, 'status=' + login.status);
    check('会话 Cookie 带 Secure', /;\s*Secure/i.test(cookie), cookie.replace(/superedu_session=[^;]+/, 'superedu_session=***').slice(0, 90));
    check('会话 Cookie 仍是 HttpOnly + SameSite', /HttpOnly/i.test(cookie) && /SameSite=Lax/i.test(cookie));

    const plain = await call('http://127.0.0.1:' + port + '/api/v1/health').catch(() => ({ status: 0 }));
    check('同一端口明文 HTTP 打不通（确实是 TLS 监听）', plain.status === 0, 'status=' + plain.status);
  }
  api.kill();
} else {
  skip.push('HTTPS 握手与 Secure Cookie（无 openssl）');
}

console.log('\n[4] 明文试点模式：Cookie 不带 Secure（对照组）');
const portPlain = 9300 + Math.floor(Math.random() * 60);
const plainApi = startApi({}, portPlain);
const plainBase = 'http://127.0.0.1:' + portPlain;
const plainUp = await waitUp(plainBase);
check('HTTP 模式服务可用', plainUp, 'port=' + portPlain);
if (plainUp) {
  const login = await call(plainBase + '/api/v1/auth/login', {
    method: 'POST', body: JSON.stringify({ account: 'zhang.teacher', password: 'Teach@2026' }),
  });
  const cookie = String(login.headers['set-cookie'] ?? '');
  check('HTTP 下 Cookie 不带 Secure（否则浏览器不会保存）', !/;\s*Secure/i.test(cookie), cookie.replace(/superedu_session=[^;]+/, 'superedu_session=***').slice(0, 80));
  check('HTTP 下不下发 HSTS', !login.headers['strict-transport-security']);
}
plainApi.kill();

console.log('\n[5] 反代模式：信任 X-Forwarded-Proto 时按 https 处理');
const portProxy = 9400 + Math.floor(Math.random() * 60);
const proxyApi = startApi({ SUPEREDU_TRUST_PROXY: '1' }, portProxy);
const proxyBase = 'http://127.0.0.1:' + portProxy;
const proxyUp = await waitUp(proxyBase);
check('反代模式服务可用', proxyUp, 'port=' + portProxy);
if (proxyUp) {
  const login = await call(proxyBase + '/api/v1/auth/login', {
    method: 'POST',
    headers: { 'x-forwarded-proto': 'https' },
    body: JSON.stringify({ account: 'zhang.teacher', password: 'Teach@2026' }),
  });
  const cookie = String(login.headers['set-cookie'] ?? '');
  check('反代声明 https 时 Cookie 带 Secure', /;\s*Secure/i.test(cookie), cookie.replace(/superedu_session=[^;]+/, 'superedu_session=***').slice(0, 80));
  const spoof = await call(proxyBase + '/api/v1/auth/login', {
    method: 'POST',
    headers: { 'x-forwarded-proto': 'http' },
    body: JSON.stringify({ account: 'zhang.teacher', password: 'Teach@2026' }),
  });
  check('反代声明 http 时 Cookie 不带 Secure', !/;\s*Secure/i.test(String(spoof.headers['set-cookie'] ?? '')));
}
proxyApi.kill();

rmSync(workRoot, { recursive: true, force: true });

console.log('\n结果：通过 ' + pass + ' 项，失败 ' + fail.length + ' 项，跳过 ' + skip.length + ' 项' + (fail.length ? '（' + fail.join('、') + '）' : ''));
if (skip.length) console.log('跳过：' + skip.join('；'));
process.exit(fail.length ? 1 : 0);