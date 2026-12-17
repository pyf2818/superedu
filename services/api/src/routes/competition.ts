/** 比赛信息中枢：源登记 / 采集 / 时间线 / 文件中心；与 Agent 工具共用采集实现，数据只存一处 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, extname, join } from 'node:path';
import { addSource, collectCompetition, compDir, readCompetitionState, sortTimelineNodes, type TimelineNode } from '../../../../agent-runtime/src/index.ts';
import type { Router } from '../http/router.ts';
import { searchOfficial } from '../competition/search.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { COMPETITION_PRESETS } from '../competition/presets.ts';
import { readSourceText } from '../../../../agent-runtime/src/tools/competition/store.ts';
import { cleanPageText } from '../../../../agent-runtime/src/tools/competition/crawl.ts';
import { getHubEvent, listHub } from '../competition/hub/index.ts';

const MAX_UPLOAD = 5 * 1024 * 1024;
const NAME_RE = /^[\w\u4e00-\u9fa5.()（）-]+$/;

const MIME: Record<string, string> = {
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.zip': 'application/zip',
};

/** 分组统计：让界面能直接显示「哪一类节点缺失」，而不是只给一堆点 */
function groupCount(nodes: TimelineNode[]): Record<string, number> {
  const order = ['规程', '报名', '材料', '比赛', '公示', '其他'];
  const counts: Record<string, number> = {};
  for (const key of order) counts[key] = nodes.filter((n) => n.category === key).length;
  return counts;
}

export function registerCompetitionRoutes(router: Router, workspaceRoot: string): void {
  router.get('/api/v1/competition/hub', ({ res, query }) => {
    const view = listHub({
      q: query.get('q') ?? '',
      level: query.get('level') ?? '',
      track: query.get('track') ?? '',
    });
    sendJson(res, 200, view);
  });

  router.get('/api/v1/competition/hub/:id', ({ res, params }) => {
    const event = getHubEvent(params.id ?? '');
    if (!event) {
      sendJson(res, 404, { error: 'not_found', message: '赛事图鉴中没有这个条目：' + params.id });
      return;
    }
    sendJson(res, 200, { event });
  });

  router.get('/api/v1/competition/sources', ({ res }) => {
    const state = readCompetitionState(workspaceRoot);
    sendJson(res, 200, {
      items: state.sources.map((s) => ({
        id: s.id, name: s.name, kind: s.kind, url: s.url ?? null,
        lastStatus: s.lastStatus ?? 'never', lastRunAt: s.lastRunAt ?? null,
        lastError: s.lastError ?? null, nodeCount: s.nodeCount ?? 0, createdAt: s.createdAt,
      })),
      lastRunAt: state.lastRunAt ?? null,
      runs: state.runs.slice(-10).reverse(),
    });
  }, { roles: ['teacher', 'org_admin'] });

  router.get('/api/v1/competition/presets', ({ res }) => {
    const state = readCompetitionState(workspaceRoot);
    const taken = new Set(state.sources.map((s) => (s.url ?? '').replace(/\/+$/, '')));
    sendJson(res, 200, {
      scopes: Array.from(new Set(COMPETITION_PRESETS.map((p) => p.scope))),
      items: COMPETITION_PRESETS.map((p) => ({
        ...p,
        /** 已经按同一地址登记过的源标出来，避免重复采集同一页面 */
        imported: taken.has(p.url.replace(/\/+$/, '')),
      })),
    });
  }, { roles: ['teacher', 'org_admin'] });

  router.post('/api/v1/competition/presets/import', async ({ req, res }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const ids = Array.isArray(body.ids) ? body.ids.map((v) => asString(v)).filter(Boolean) : [];
    if (!ids.length) { sendJson(res, 400, { error: 'empty_ids', message: '请先勾选要导入的信息源' }); return; }
    const state = readCompetitionState(workspaceRoot);
    const taken = new Set(state.sources.map((s) => (s.url ?? '').replace(/\/+$/, '')));
    const added: string[] = [];
    const skipped: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];
    for (const id of ids) {
      const preset = COMPETITION_PRESETS.find((p) => p.id === id);
      if (!preset) { failed.push({ id, error: '预设不存在' }); continue; }
      if (taken.has(preset.url.replace(/\/+$/, ''))) { skipped.push(preset.name); continue; }
      const result = await addSource(workspaceRoot, { name: preset.name, kind: 'http', url: preset.url });
      if (result.ok) { added.push(preset.name); taken.add(preset.url.replace(/\/+$/, '')); }
      else failed.push({ id, error: result.error });
    }
    sendJson(res, 200, { added, skipped, failed, total: readCompetitionState(workspaceRoot).sources.length });
  }, { roles: ['teacher', 'org_admin'] });

  // 源页面完整抓取正文：时间线节点只是证据摘录，这里给的是整页原文
  router.get('/api/v1/competition/sources/:id/content', ({ res, params }) => {
    const state = readCompetitionState(workspaceRoot);
    const source = state.sources.find((s) => s.id === params.id);
    if (!source) { sendJson(res, 404, { error: 'not_found', message: '没有这个信息源' }); return; }
    // 读时再清洗一遍：旧采集落盘的正文里还带着站点导航/页脚，不用重采也能看到干净内容
    const content = cleanPageText(readSourceText(workspaceRoot, source.id));
    sendJson(res, 200, { sourceId: source.id, name: source.name, url: source.url ?? null, chars: content.length, contentAt: source.contentAt ?? null, content });
  }, { roles: ['teacher', 'org_admin'] });

  router.post('/api/v1/competition/sources', async ({ req, res }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const kind = asString(body.kind, 'http') === 'local' ? 'local' : 'http';
    const result = await addSource(workspaceRoot, {
      name: asString(body.name),
      kind,
      ...(asString(body.url) ? { url: asString(body.url).trim() } : {}),
      ...(asString(body.text) ? { text: asString(body.text) } : {}),
    });
    if (!result.ok) { sendJson(res, 400, { error: 'bad_source', message: result.error }); return; }
    sendJson(res, 201, { source: result.source });
  }, { roles: ['teacher', 'org_admin'] });

  // 联网检索：只用公开搜索页找候选官方入口，搜到的链接仍需人工确认后再采集
  router.post('/api/v1/competition/search', async ({ req, res }) => {
    let body: Record<string, unknown> = {};
    try {
      body = await readBody(req);
    } catch {
      body = {};
    }
    const term = asString(body.query).trim();
    if (term.length < 2) {
      sendJson(res, 400, { error: 'bad_query', message: '检索词至少两个字' });
      return;
    }
    const result = await searchOfficial(term);
    if (!result.ok) {
      sendJson(res, 502, { error: 'search_failed', message: '联网检索失败：' + result.error });
      return;
    }
    sendJson(res, 200, { query: term, hits: result.hits, note: result.note });
  }, { roles: ['teacher', 'org_admin'] });

  router.post('/api/v1/competition/collect', async ({ req, res }) => {
    let body: Record<string, unknown> = {};
    try {
      body = await readBody(req);
    } catch {
      body = {};
    }
    const sourceId = asString(body.sourceId);
    const result = await collectCompetition(workspaceRoot, {
      ...(sourceId ? { sourceId } : {}),
      withFiles: body.withFiles === true,
    });
    const state = readCompetitionState(workspaceRoot);
    const ok = result.runs.filter((r) => r.status === 'ok').length;
    sendJson(res, 200, {
      runs: result.runs,
      okSources: ok,
      failedSources: result.runs.length - ok,
      addedNodes: result.nodes.length,
      addedAttachments: result.attachments.length,
      totalNodes: state.nodes.length,
    });
  }, { roles: ['teacher', 'org_admin'] });

  router.get('/api/v1/competition/timeline', ({ res }) => {
    const state = readCompetitionState(workspaceRoot);
    const nodes = sortTimelineNodes(state.nodes);
    sendJson(res, 200, {
      nodes,
      groups: groupCount(nodes),
      sources: state.sources.map((s) => ({ id: s.id, name: s.name, kind: s.kind, lastStatus: s.lastStatus ?? 'never' })),
      lastRunAt: state.lastRunAt ?? null,
      /** 缺年份只有月日的节点单独标出，界面必须提示「待确认」 */
      needsReview: nodes.filter((n) => !n.date).length,
    });
  });

  router.get('/api/v1/competition/files', ({ res }) => {
    const dir = join(compDir(workspaceRoot), 'files');
    const items = existsSync(dir) ? readdirSync(dir).filter((f) => !f.startsWith('.')).map((f) => {
      const abs = join(dir, f);
      const buffer = readFileSync(abs);
      return {
        name: f,
        size: statSync(abs).size,
        updatedAt: statSync(abs).mtime.toISOString(),
        sha256: createHash('sha256').update(buffer).digest('hex'),
      };
    }) : [];
    const state = readCompetitionState(workspaceRoot);
    sendJson(res, 200, {
      items,
      /* 采集时登记的远程附件：已下载的在 items 里，未下载的在这里说明原因 */
      remote: state.attachments,
      /* 附件正文逐字抽取的奖项：每条绑定原文证据，供教师校核 */
      awards: state.awards ?? [],
    });
  }, { roles: ['teacher', 'org_admin'] });

  router.post('/api/v1/competition/files', async ({ req, res }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const rawName = asString(body.name).trim();
    const name = basename(rawName);
    if (!name || rawName !== name || /[\\/:]/.test(rawName) || !NAME_RE.test(name)) {
      sendJson(res, 400, { error: 'bad_name', message: '文件名只允许中英文、数字、点、短横线与括号，且不能包含路径' });
      return;
    }
    const text = asString(body.text);
    const base64 = asString(body.base64);
    let buffer: Buffer;
    if (base64) {
      try { buffer = Buffer.from(base64, 'base64'); } catch { sendJson(res, 400, { error: 'bad_base64' }); return; }
    } else if (text) {
      buffer = Buffer.from(text, 'utf8');
    } else {
      sendJson(res, 400, { error: 'empty_content', message: '请提供 text 或 base64 内容' });
      return;
    }
    if (!buffer.byteLength) { sendJson(res, 400, { error: 'empty_content' }); return; }
    if (buffer.byteLength > MAX_UPLOAD) { sendJson(res, 413, { error: 'too_large', message: '单文件上限 5MB' }); return; }
    const dir = join(compDir(workspaceRoot), 'files');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), buffer);
    sendJson(res, 201, { name, size: buffer.byteLength, sha256: createHash('sha256').update(buffer).digest('hex') });
  }, { roles: ['teacher', 'org_admin'] });

  router.get('/api/v1/competition/files/:name/raw', ({ res, params }) => {
    const name = basename(params.name ?? '');
    const abs = join(compDir(workspaceRoot), 'files', name);
    if (!name || !existsSync(abs)) { sendJson(res, 404, { error: 'not_found' }); return; }
    const buffer = readFileSync(abs);
    const mime = MIME[extname(name).toLowerCase()] ?? 'application/octet-stream';
    res.writeHead(200, {
      'content-type': mime,
      'content-length': String(buffer.byteLength),
      'content-disposition': mime.startsWith('text/') ? 'inline' : 'attachment; filename="' + encodeURIComponent(name) + '"',
      // HTML 是抓取回来的外部内容：按仓库 HTML 出口惯例加沙箱 CSP + nosniff，防同源存储型 XSS
      ...(extname(name).toLowerCase() === '.html' ? {
        'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
        'X-Content-Type-Options': 'nosniff',
      } : {}),
    });
    res.end(buffer);
  }, { roles: ['teacher', 'org_admin'] });
}
