/**
 * 压测脚本（P2）：并发打接口，给出成功率、RPS 与 p50/p95/p99 延迟。
 * 用法：node tools/load-test.mjs --spawn --concurrency=500 --requests=5000 [--no-keepalive]
 * 口径说明：
 *  - 并发是真并发（同时在途的 HTTP 请求数），不是「每秒请求数」；本机 loopback，不含网络与 TLS 开销。
 *  - 默认复用连接（keep-alive，maxSockets=并发数），与真实浏览器行为一致；`--no-keepalive` 用短连接，
 *    用来暴露「本机端口耗尽」这类环境限制（500 并发短连接会把 TIME_WAIT 打满，失败率会失真）。
 *  - 复用有限几个真实会话，压的是「服务端并发处理能力」，不是「登录吞吐」。
 *  - 默认打 127.0.0.1（单一 IPv4 路径）。用 localhost 会让客户端同时试 ::1 与 127.0.0.1，
 *    高并发下把服务端接受队列顶满，报出来的是一批 ECONNREFUSED——那是地址族问题，不是服务容量问题。
 *  - 结果只代表当前机器与当前数据规模，不能直接外推成生产容量结论。
 */
import { spawn } from 'node:child_process';
import { Agent, request as httpRequest } from 'node:http';
import { join } from 'node:path';

const SPAWN_PORT = Number(process.env.SUPEREDU_LOAD_PORT ?? 8896);
const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith('--' + name + '='));
  return hit ? Number(hit.split('=')[1]) : fallback;
};
const concurrency = arg('concurrency', 50);
const total = arg('requests', 1000);
const keepAlive = !process.argv.includes('--no-keepalive');
const withSpawn = process.argv.includes('--spawn');
const HOST = process.env.SUPEREDU_LOAD_HOST ?? '127.0.0.1';
let BASE = process.env.SUPEREDU_API ?? 'http://' + HOST + ':' + (withSpawn ? SPAWN_PORT : 8787) + '/api/v1';

const agent = new Agent({ keepAlive, maxSockets: concurrency, maxFreeSockets: 128 });

/** 用 node:http 而不是 fetch：需要显式控制连接复用与拿到底层错误码 */
function hit(url, headers, method = 'GET', body) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const req = httpRequest(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method,
        headers: { ...headers, ...(body ? { 'Content-Type': 'application/json', 'Content-Length': new TextEncoder().encode(body).length } : {}) },
        agent,
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode ?? 0, cookie: res.headers['set-cookie']?.[0] ?? '', error: '' }));
      },
    );
    req.on('error', (err) => resolve({ status: 0, cookie: '', error: err.code ?? err.message }));
    if (body) req.write(body);
    req.end();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let child;
async function waitHealth(timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const res = await hit(BASE + '/health', {});
    if (res.status === 200) return true;
    await sleep(300);
  }
  return false;
}

const endpointsOf = (cookie) => [
  { name: 'health', url: BASE + '/health', headers: {} },
  { name: 'kb.search', url: BASE + '/kb/search?q=' + encodeURIComponent('函数 参数传递') + '&topK=5', headers: { Cookie: cookie } },
  { name: 'settings.prefs', url: BASE + '/settings/prefs', headers: { Cookie: cookie } },
];

async function main() {
  if (withSpawn) {
    child = spawn(process.execPath, ['services/api/src/server.ts'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        SUPEREDU_PORT: String(SPAWN_PORT),
        SUPEREDU_WORKSPACE: process.env.SUPEREDU_WORKSPACE ?? join(process.cwd(), '.tmp', 'load-workspace'),
      },
    });
    child.stdout.on('data', () => {});
    child.stderr.on('data', (b) => process.stderr.write('[api] ' + String(b)));
  }
  if (!(await waitHealth())) throw new Error('接口未就绪');

  const login = await hit(BASE + '/auth/login', {}, 'POST', JSON.stringify({ account: 'zhang.teacher', password: 'Teach@2026' }));
  if (login.status !== 200) throw new Error('登录失败：' + login.status + ' ' + login.error);
  const endpoints = endpointsOf(login.cookie.split(';')[0]);

  const latencies = [];
  const outcomes = new Map();
  let issued = 0;
  let failed = 0;

  const startedAt = Date.now();
  async function worker() {
    for (;;) {
      const index = issued;
      if (index >= total) return;
      issued += 1;
      const ep = endpoints[index % endpoints.length];
      const t0 = process.hrtime.bigint();
      const res = await hit(ep.url, ep.headers);
      latencies.push(Number(process.hrtime.bigint() - t0) / 1e6);
      const key = res.status ? ep.name + ':' + res.status : ep.name + ':' + res.error;
      outcomes.set(key, (outcomes.get(key) ?? 0) + 1);
      if (res.status === 0 || res.status >= 400) failed += 1;
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsed = (Date.now() - startedAt) / 1000;
  latencies.sort((a, b) => a - b);
  const pct = (p) => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] ?? 0;

  console.log('连接复用=' + (keepAlive ? 'on' : 'off') + ' 并发=' + concurrency + ' 请求=' + latencies.length + ' 用时=' + elapsed.toFixed(2) + 's');
  console.log('RPS=' + (latencies.length / elapsed).toFixed(1) + ' 失败=' + failed + ' 成功率=' + ((1 - failed / latencies.length) * 100).toFixed(2) + '%');
  console.log('延迟 p50=' + pct(0.5).toFixed(1) + 'ms p95=' + pct(0.95).toFixed(1) + 'ms p99=' + pct(0.99).toFixed(1) + 'ms max=' + (latencies.at(-1) ?? 0).toFixed(1) + 'ms');
  console.log('结果分布：' + Array.from(outcomes.entries()).sort().map(([k, v]) => k + '=' + v).join(' '));
  // 机器可读摘要：实测报告直接引用这份数据，避免人工誊抄出错
  console.log('SUMMARY ' + JSON.stringify({
    concurrency,
    requests: latencies.length,
    elapsedSeconds: Number(elapsed.toFixed(2)),
    rps: Number((latencies.length / elapsed).toFixed(1)),
    failed,
    successRate: Number(((1 - failed / latencies.length) * 100).toFixed(2)),
    p50: Number(pct(0.5).toFixed(1)),
    p95: Number(pct(0.95).toFixed(1)),
    p99: Number(pct(0.99).toFixed(1)),
    max: Number((latencies.at(-1) ?? 0).toFixed(1)),
    keepAlive,
    outcomes: Object.fromEntries(outcomes),
  }));

  agent.destroy();
  if (child) child.kill();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('[load] ' + (err instanceof Error ? err.message : String(err)));
  if (child) child.kill();
  process.exit(1);
});