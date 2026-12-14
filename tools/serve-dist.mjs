/**
 * 本地预览静态服务（开发工具，不参与交付部署）：托管某个应用的 dist，并把 /api 反向代理到本地后端。
 * 用法：node tools/serve-dist.mjs apps/student-web/dist 5180
 * 存在的理由：三端构建产物用相对路径 + 同源 /api，直接 file:// 打开拿不到接口，需要这么一个小服务做浏览器实测。
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { listenHost, logAccess } from '../services/api/src/http/lan.ts';

const root = resolve(process.cwd(), process.argv[2] ?? 'apps/student-web/dist');
const port = Number(process.argv[3] ?? 5180);
const host = listenHost(process.env);
const apiTarget = process.env.SUPEREDU_PROXY ?? 'http://localhost:8787';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.md': 'text/plain; charset=utf-8',
};

function proxy(req, res) {
  const target = new URL(apiTarget);
  const upstream = httpRequest(
    { hostname: target.hostname, port: target.port, path: req.url, method: req.method, headers: { ...req.headers, host: target.host } },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on('error', () => {
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'proxy_failed', target: apiTarget }));
  });
  req.pipe(upstream);
}

const server = createServer((req, res) => {
  if ((req.url ?? '').startsWith('/api/')) {
    proxy(req, res);
    return;
  }
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let file = join(root, urlPath === '/' ? 'index.html' : urlPath);
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
  createReadStream(file).pipe(res);
});

// 端口被占用时直接报错退出，避免「以为起来了其实连的是别人的服务」
server.on('error', (err) => {
  console.error('端口 ' + port + ' 不可用：' + err.message);
  process.exit(1);
});
server.listen(port, host, () => {
  const urls = logAccess('serve-dist', '静态站点', port);
  console.log('[serve-dist] ' + root + '（/api → ' + apiTarget + '）');
  void urls;
});