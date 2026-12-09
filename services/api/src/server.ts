/** 本地服务入口：node services/api/src/server.ts（Node 原生类型擦除，无需构建） */
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { corsHeaders, sendJson } from './http/respond.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
const workspaceRoot = process.env.SUPEREDU_WORKSPACE
  ? resolve(process.env.SUPEREDU_WORKSPACE)
  : join(repoRoot, '.superedu-workspace');
const port = Number(process.env.SUPEREDU_PORT ?? 8787);

const app = createApp({ workspaceRoot, dataDir: join(workspaceRoot, '.data') });

const server = createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders());
    res.end();
    return;
  }
  app.router
    .handle(req, res)
    .then((matched) => {
      if (!matched) sendJson(res, 404, { error: 'not_found', path: req.url });
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      if (!res.headersSent) sendJson(res, 500, { error: 'internal_error', message });
    });
});

server.listen(port, () => {
  const stats = app.kb.stats();
  console.log('[superedu-api] listening http://localhost:' + port);
  console.log('[superedu-api] workspace: ' + workspaceRoot);
  console.log('[superedu-api] model: ' + app.runtime.modelLabel());
  console.log('[superedu-api] kb: ' + stats.bases + ' 库 / ' + stats.docs + ' 文档 / ' + stats.chunks + ' 片段');
  const practice = app.practice.stats();
  console.log('[superedu-api] practice: ' + practice.sets + ' 题目集 / ' + practice.questions + ' 题 / ' + practice.attempts + ' 次作答 / ' + practice.wrongs + ' 道未订正错题');
});
