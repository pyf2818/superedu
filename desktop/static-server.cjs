/**
 * Electron 桌面壳：内置静态站点服务（三端同源 /api 代理，按主机名隔离登录态）+ 拉起后端接口子进程。
 * 三端产物各自独立 origin：教师端 127.0.0.1、学生端 localhost、管理端 [::1]，切换工作端不串登录 Cookie。
 */
'use strict';

const { createReadStream, existsSync, statSync } = require('node:fs');
const { createServer, request: httpRequest } = require('node:http');
const { extname, join, resolve, sep } = require('node:path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'text/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

/** Host 头 → 工作端：教师端 127.0.0.1、学生端 localhost、管理端 [::1] */
function roleOfHost(hostHeader) {
  const raw = String(hostHeader || '').trim().toLowerCase();
  const host = raw.startsWith('[') ? raw.slice(0, raw.indexOf(']') + 1) : raw.split(':')[0];
  if (host === '127.0.0.1') return 'teacher';
  if (host === 'localhost') return 'student';
  if (host === '[::1]' || host === '::1') return 'admin';
  return null;
}

function isLoopback(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function createStaticServer({ appsRoot, apiPort }) {
  const roots = {
    teacher: join(appsRoot, 'teacher-web', 'dist'),
    student: join(appsRoot, 'student-web', 'dist'),
    admin: join(appsRoot, 'admin-web', 'dist'),
  };

  function proxy(req, res) {
    const upstream = httpRequest(
      {
        hostname: '127.0.0.1',
        port: apiPort,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: '127.0.0.1:' + apiPort },
      },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ error: 'api_unreachable', message: '后台服务未就绪，请稍候重试' }));
    });
    req.pipe(upstream);
  }

  function serveFile(req, res, root, urlPath) {
    const clean = decodeURIComponent(urlPath.split('?')[0] || '/');
    let file = resolve(join(root, clean === '/' ? 'index.html' : clean));
    const rootAbs = resolve(root);
    // 防止 ../ 路径穿越到应用目录之外
    if (file !== rootAbs && !file.startsWith(rootAbs + sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('forbidden');
      return;
    }
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(rootAbs, 'index.html');
    if (!existsSync(file)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('frontend not built');
      return;
    }
    const ext = extname(file).toLowerCase();
    const isHtml = ext === '.html';
    res.writeHead(200, {
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      'Cache-Control': isHtml ? 'no-store' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(file).pipe(res);
  }

  const server = createServer((req, res) => {
    if (!isLoopback(req.socket.remoteAddress || '')) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('forbidden');
      return;
    }
    const url = req.url || '/';
    if (url.startsWith('/api/')) {
      proxy(req, res);
      return;
    }
    if (url === '/__desktop/hosts') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ teacher: '127.0.0.1', student: 'localhost', admin: '::1' }));
      return;
    }
    const role = roleOfHost(req.headers.host);
    if (!role) {
      res.writeHead(421, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('misdirected request');
      return;
    }
    serveFile(req, res, roots[role], url);
  });

  return new Promise((resolvePort, reject) => {
    server.once('error', reject);
    // 双栈监听：同时支持 127.0.0.1 / localhost / [::1]；请求处理里已限制只接受回环来源
    server.listen(0, '::', () => {
      const address = server.address();
      resolvePort({
        port: typeof address === 'object' && address ? address.port : 0,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

module.exports = { createStaticServer, roleOfHost };
