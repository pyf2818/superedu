/** 本地服务入口：node services/api/src/server.ts（Node 原生类型擦除，无需构建） */
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { corsHeaders, sendJson } from './http/respond.ts';
import { listenHost, logAccess } from './http/lan.ts';
import { applySecurityHeaders, secureOf, tlsFromEnv, type TlsMaterial } from './http/tls.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
const workspaceRoot = process.env.SUPEREDU_WORKSPACE
  ? resolve(process.env.SUPEREDU_WORKSPACE)
  : join(repoRoot, '.superedu-workspace');
const port = Number(process.env.SUPEREDU_PORT ?? 8787);
// 学校试点默认监听全网卡：教师机/学生机/管理机在同一网段即可访问，不必再装 nginx
const host = listenHost(process.env);

const app = createApp({ workspaceRoot, dataDir: join(workspaceRoot, '.data') });

// 证书配置错误就让启动失败：绝不能因为证书没配好而静默退回明文 HTTP
let tls: TlsMaterial | undefined;
try {
  tls = tlsFromEnv(process.env);
} catch (err) {
  console.error('[superedu-api] ' + (err instanceof Error ? err.message : String(err)));
  process.exit(1);
}

function handle(req: IncomingMessage, res: ServerResponse): void {
  const secure = secureOf(req);
  for (const [name, value] of Object.entries(applySecurityHeaders(secure))) {
    if (!res.hasHeader(name)) res.setHeader(name, value);
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders());
    res.end();
    return;
  }
  app.router
    .handle(req, res)
    .then((matched) => {
      if (!matched) sendJson(res, 404, { error: 'not_found' });
    })
    .catch((err: unknown) => {
      // 兜底（router 已统一处理绝大多数异常）：细节只进 console.error 做审计，
      // 对外不回显内部信息（路径/JSON 原文等），避免泄漏实现细节
      console.error('[superedu-api] 请求处理异常：' + (err instanceof Error ? (err.stack ?? err.message) : String(err)));
      if (!res.headersSent) sendJson(res, 500, { error: 'internal_error', message: '服务内部错误，请稍后再试' });
    });
}

const server = tls ? createHttpsServer({ key: tls.key, cert: tls.cert }, handle) : createHttpServer(handle);

/**
 * 连接复用参数：Node 默认 5 秒空闲就回收 keep-alive 连接，
 * 而前端/脚本的连接池会一直复用旧连接，回收瞬间发请求就会拿到 ECONNRESET。
 * 把空闲回收放到客户端之后，能把这这类「偶发网络错误」真正消掉。
 */
server.keepAliveTimeout = 65_000;
server.headersTimeout = 70_000;

/**
 * 监听队列：默认 511 在 500 并发下会把新连接挤掉（客户端看到 ECONNREFUSED）。
 * 调到 4096，让高并发首波连接先排队而不是直接被拒。
 */
const LISTEN_BACKLOG = Number(process.env.SUPEREDU_LISTEN_BACKLOG ?? 4096);

/**
 * 监听目标：默认走双栈的 '::'。
 * 原因：Node 17 起 localhost 优先解析成 ::1，只监听 0.0.0.0（纯 IPv4）时，
 * 走 localhost 的客户端会直接拿到 ECONNREFUSED——压测里 500 并发有近一成连接就是这么丢的。
 * '::' 默认不开 ipv6Only，IPv4 客户端同样能连。
 */
function listenTarget(): string {
  if (host !== '0.0.0.0') return host;
  return process.env.SUPEREDU_IPV6 === '0' ? '0.0.0.0' : '::';
}

function onListening(): void {
  const stats = app.kb.stats();
  logAccess('superedu-api', '接口', port);
  console.log('[superedu-api] 监听地址：' + (tls ? 'https://' : 'http://') + host + (host === '0.0.0.0' ? '（全网卡）' : ''));
  if (tls) console.log('[superedu-api] HTTPS 已启用（证书来源：' + tls.source + '），Cookie 将带 Secure，并下发 HSTS');
  else if (process.env.SUPEREDU_TRUST_PROXY === '1') console.log('[superedu-api] 明文监听 + 信任反向代理（X-Forwarded-Proto 生效，Cookie 按 https 加 Secure）');
  else console.log('[superedu-api] 明文 HTTP：仅限校内网试点，对外请配置 SUPEREDU_TLS_CERT_FILE / SUPEREDU_TLS_KEY_FILE');
  console.log('[superedu-api] workspace: ' + workspaceRoot);
  console.log('[superedu-api] model: ' + app.runtime.modelState().label);
  console.log('[superedu-api] kb: ' + stats.bases + ' 库 / ' + stats.docs + ' 文档 / ' + stats.chunks + ' 片段');
  const practice = app.practice.stats();
  console.log('[superedu-api] practice: ' + practice.sets + ' 题目集 / ' + practice.questions + ' 题 / ' + practice.attempts + ' 次作答 / ' + practice.wrongs + ' 道未订正错题');
}

/** 双栈不可用（系统关了 IPv6）就退回纯 IPv4，而不是启动失败 */
function listenWithFallback(target: string, attempt = 0): void {
  server.once('error', (err: NodeJS.ErrnoException) => {
    const dualStackIssue = target === '::' && (err.code === 'EADDRNOTAVAIL' || err.code === 'EAFNOSUPPORT');
    if (dualStackIssue && attempt === 0) {
      console.error('[superedu-api] 本机不支持 IPv6 监听，退回 0.0.0.0（走 localhost 的 IPv6 客户端可能连不上）');
      listenWithFallback('0.0.0.0', 1);
      return;
    }
    console.error('[superedu-api] 监听失败：' + err.message);
    process.exit(1);
  });
  server.listen(port, target, LISTEN_BACKLOG, onListening);
}

listenWithFallback(listenTarget());
