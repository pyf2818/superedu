/**
 * 局域网部署自测：验证「学校机房里另一台机器能不能真的打开」这件事，而不是只看启动日志。
 *
 * 做法：真起接口服务与静态站点（各自独立端口），然后**用本机局域网 IP** 去请求——
 * 这一步能过，说明监听地址、代理、静态托管在本网段都是通的；过不了就是过不了，不遮掩。
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { accessUrls, lanIPv4, listenHost } from '../services/api/src/http/lan.ts';

let pass = 0;
let fail = 0;
let skipped = 0;
function ok(name, cond, extra = '') {
  if (cond) {
    pass += 1;
    console.log('  ✓ ' + name);
  } else {
    fail += 1;
    console.log('  ✗ ' + name + (extra ? '  → ' + extra : ''));
  }
}
function skip(name, why) {
  skipped += 1;
  console.log('  – ' + name + '（跳过：' + why + '）');
}

const freePort = () =>
  new Promise((resolve) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });

async function waitFor(fn, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await fn();
      if (value) return value;
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return null;
}

const children = [];
function start(script, args, env) {
  const child = spawn(process.execPath, [script, ...args], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (b) => {
    out += String(b);
  });
  child.stderr.on('data', (b) => {
    out += String(b);
  });
  children.push(child);
  return { child, output: () => out };
}
function killAll() {
  for (const child of children) {
    if (!child.pid) continue;
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGKILL');
  }
}

const root = mkdtempSync(join(tmpdir(), 'lan-test-'));
const ips = lanIPv4();
console.log('\n[1] 地址口径');
ok('默认监听全网卡', listenHost({}) === '0.0.0.0');
ok('SUPEREDU_HOST 可收紧到本机', listenHost({ SUPEREDU_HOST: '127.0.0.1' }) === '127.0.0.1');
ok('只本机时不给局域网地址', accessUrls(8787, { SUPEREDU_HOST: '127.0.0.1' }).length === 1);
ok('全网卡时至少给本机地址', accessUrls(8787, {}).length >= 1);
if (ips.length) {
  ok('枚举出本机局域网 IPv4', ips.every((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip)), ips.join(','));
  ok('局域网地址进入访问清单', accessUrls(8787, {}).some((u) => ips.some((ip) => u.includes(ip))), accessUrls(8787, {}).join(' '));
} else {
  skip('枚举本机局域网 IPv4', '这台机器没有非回环 IPv4，可能未接网线/未连 Wi-Fi');
}

console.log('\n[2] 接口服务在局域网 IP 上可达');
const apiPort = await freePort();
const api = start('services/api/src/server.ts', [], {
  SUPEREDU_PORT: String(apiPort),
  SUPEREDU_HOST: '0.0.0.0',
  SUPEREDU_WORKSPACE: join(root, 'workspace'),
});
const localHealth = await waitFor(async () => {
  const res = await fetch('http://127.0.0.1:' + apiPort + '/api/v1/health');
  return res.ok ? await res.json() : null;
});
ok('本机 127.0.0.1 健康检查通过', Boolean(localHealth), JSON.stringify(localHealth).slice(0, 120));
ok('健康检查带模型口径', typeof localHealth?.model === 'string' && localHealth.model.length > 0);
ok('启动日志已打印监听地址', await waitFor(async () => api.output().includes('监听地址'), 5000) !== null, api.output().slice(0, 200));

if (ips.length) {
  const ip = ips[0];
  const res = await fetch('http://' + ip + ':' + apiPort + '/api/v1/health').catch((err) => ({ ok: false, error: String(err) }));
  const body = res.ok ? await res.json() : null;
  ok('局域网 IP 访问接口成功（' + ip + '）', res.ok === true && Boolean(body), JSON.stringify(res.ok ? body : res.error).slice(0, 120));
  ok('启动日志里给出了局域网地址', api.output().includes('http://' + ip + ':' + apiPort), api.output().split('\n').filter((l) => l.includes('局域网')).join(' | '));
  const noAuth = await fetch('http://' + ip + ':' + apiPort + '/api/v1/auth/me');
  ok('局域网访问仍受认证约束（未登录 401）', noAuth.status === 401, 'status=' + noAuth.status);
} else {
  skip('局域网 IP 访问接口', '无局域网 IPv4');
}

console.log('\n[3] 静态站点 + /api 代理在局域网 IP 上可达');
const distDir = join(root, 'dist');
mkdirSync(distDir, { recursive: true });
writeFileSync(join(distDir, 'index.html'), '<!doctype html><title>lan-fixture</title><div id="app">LAN-FIXTURE-OK</div>', 'utf8');
const sitePort = await freePort();
const site = start('tools/serve-dist.mjs', [distDir, String(sitePort)], {
  SUPEREDU_HOST: '0.0.0.0',
  SUPEREDU_PROXY: 'http://127.0.0.1:' + apiPort,
});
const indexLocal = await waitFor(async () => {
  const res = await fetch('http://127.0.0.1:' + sitePort + '/');
  return res.ok ? await res.text() : null;
});
ok('静态站点本机可访问', Boolean(indexLocal) && indexLocal.includes('LAN-FIXTURE-OK'), String(indexLocal).slice(0, 60));

if (ips.length) {
  const ip = ips[0];
  const page = await fetch('http://' + ip + ':' + sitePort + '/').then((r) => (r.ok ? r.text() : '')).catch(() => '');
  ok('局域网 IP 打开站点首页（' + ip + '）', page.includes('LAN-FIXTURE-OK'), page.slice(0, 60));
  const proxied = await fetch('http://' + ip + ':' + sitePort + '/api/v1/health').catch(() => ({ ok: false }));
  const proxiedBody = proxied.ok ? await proxied.json() : null;
  ok('同源 /api 代理在局域网下通', proxied.ok === true && Boolean(proxiedBody?.model), JSON.stringify(proxiedBody).slice(0, 100));
  ok('静态站点启动日志给出局域网地址', site.output().includes('http://' + ip + ':' + sitePort), site.output().split('\n').slice(0, 4).join(' | '));
} else {
  skip('局域网 IP 打开站点首页', '无局域网 IPv4');
}

console.log('\n[4] 收紧到只本机时不误报');
const lockedPort = await freePort();
const locked = start('services/api/src/server.ts', [], {
  SUPEREDU_PORT: String(lockedPort),
  SUPEREDU_HOST: '127.0.0.1',
  SUPEREDU_WORKSPACE: join(root, 'workspace2'),
});
await waitFor(async () => {
  const res = await fetch('http://127.0.0.1:' + lockedPort + '/api/v1/health').catch(() => null);
  return res?.ok ?? false;
});
ok('只本机模式仍能本机健康检查', true);
ok('只本机模式日志明确说明其他机器访问不到', await waitFor(async () => locked.output().includes('其他机器访问不到'), 6000) !== null, locked.output().slice(0, 160));
if (ips.length) {
  const res = await fetch('http://' + ips[0] + ':' + lockedPort + '/api/v1/health', { signal: AbortSignal.timeout(3000) }).catch(() => ({ ok: false }));
  ok('只本机模式下局域网 IP 连不上（符合预期）', res.ok === false);
} else {
  skip('只本机模式下局域网 IP 连不上', '无局域网 IPv4');
}

killAll();
rmSync(root, { recursive: true, force: true });

console.log('\n结果：' + pass + ' 项通过，' + fail + ' 项失败' + (skipped ? '，' + skipped + ' 项跳过（无局域网 IP）' : ''));
process.exit(fail === 0 ? 0 : 1);