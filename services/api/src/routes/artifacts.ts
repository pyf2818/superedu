/** 产物路由：列表 + 原文预览 + 文档格式导出；HTML 以 CSP sandbox 头返回，防止生成内容取得同源能力 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import type { Router } from '../http/router.ts';
import type { Identity } from '../auth/service.ts';
import { sendBinary, sendJson, sendText, asString, readBody } from '../http/respond.ts';
import { groupVersions, isTextArtifact, lineDiff, readArtifact } from '../artifacts/versions.ts';
/** 交付文件名与可导出格式都由渲染入口决定，路由不再自己判断扩展名 */
import { exportArtifact, exportTargetsOf, type OfficeFormat } from '../../../render/src/index.ts';

interface ArtifactItem { name: string; size: number; updatedAt: number; type: string; url: string; exportable: OfficeFormat[] }

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
/** 这些格式必须按字节下发：按 utf8 转成字符串会把中文与压缩流破坏成打不开的文件 */
const BINARY_EXT = new Set(['.pdf', '.docx', '.xlsx', '.pptx']);
const SANDBOX_CSP = "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:";

export type WorkspacePicker = (identity: Identity | null) => string;

export function registerArtifactRoutes(router: Router, rootFor: WorkspacePicker): void {
  // 目录按调用者解析：每个身份有自己的工作区（游客用固定游客目录），互相不串
  const dirOf = (identity: Identity | null): string => join(rootFor(identity), 'artifacts');

  // 版本分组：同一基名的多次产出放在一起，供「产物版本对比」选择
  router.get('/api/v1/artifacts/versions', ({ res, query, identity }) => {
    const dir = dirOf(identity);
    const base = asString(query.get('base') ?? '').trim();
    const groups = groupVersions(dir);
    if (base) {
      const group = groups.find((g) => g.base === base);
      if (!group) {
        sendJson(res, 404, { error: 'not_found', message: '没有这个基名的产物版本' });
        return;
      }
      sendJson(res, 200, { group });
      return;
    }
    sendJson(res, 200, { groups, comparable: groups.filter((g) => g.comparable).length, note: '同一基名的产物归为一组；只有文本类版本之间可以对比，二进制导出件（Word/PDF/PPT/Excel）不参与版本对比。' });
  });

  // 版本对比：只允许文本类产物，超大文件如实拒绝而不是截断后假装对比
  router.get('/api/v1/artifacts/diff', ({ res, query, identity }) => {
    const dir = dirOf(identity);
    const a = basename(asString(query.get('a') ?? ''));
    const b = basename(asString(query.get('b') ?? ''));
    if (!a || !b) {
      sendJson(res, 400, { error: 'params_required', message: '需要 a 与 b 两个产物文件名' });
      return;
    }
    if (!isTextArtifact(a) || !isTextArtifact(b)) {
      sendJson(res, 400, { error: 'not_text', message: '只支持文本类产物（md/html/txt/csv/json/css/js/tsv）' });
      return;
    }
    if (a === b) {
      sendJson(res, 400, { error: 'same_file', message: '两个版本不能是同一个文件' });
      return;
    }
    const left = readArtifact(dir, a);
    if (!left.ok) {
      sendJson(res, 404, { error: 'read_failed', message: '读取 ' + a + ' 失败：' + left.reason });
      return;
    }
    const right = readArtifact(dir, b);
    if (!right.ok) {
      sendJson(res, 404, { error: 'read_failed', message: '读取 ' + b + ' 失败：' + right.reason });
      return;
    }
    const diff = lineDiff(left.text, right.text);
    sendJson(res, 200, {
      a, b,
      same: diff.rows.filter((r) => r.type === 'same').length,
      added: diff.added, removed: diff.removed,
      truncated: diff.truncated, degraded: diff.degraded, note: diff.note,
      rows: diff.rows,
    });
  });

  router.get('/api/v1/artifacts', ({ res, identity }) => {
    const dir = dirOf(identity);
    let names: string[] = [];
    try {
      names = readdirSync(dir).filter((name) => statSync(join(dir, name)).isFile());
    } catch {
      names = [];
    }
    const items: ArtifactItem[] = names.map((name) => {
      const stat = statSync(join(dir, name));
      const ext = extname(name).toLowerCase();
      return {
        name,
        size: stat.size,
        updatedAt: stat.mtimeMs,
        type: ext.replace('.', '') || 'bin',
        url: '/api/v1/artifacts/' + encodeURIComponent(name) + '/raw',
        exportable: exportTargetsOf(name),
      };
    });
    sendJson(res, 200, { items: items.sort((a, b) => b.updatedAt - a.updatedAt), count: items.length, downloadable: [...BINARY_EXT] });
  });

  // 文档格式导出：教案 .md → PDF/Word、课件 .html → PDF、表格 → Excel。
  // 与 Agent 侧 office.export 共用同一份转换实现，避免两条链路行为不一致。
  router.post('/api/v1/artifacts/export', async ({ res, req, identity }) => {
    const dir = dirOf(identity);
    const workRoot = rootFor(identity);
    let body: Record<string, unknown> = {};
    try {
      body = await readBody(req, 1024 * 1024);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_body', message: err instanceof Error ? err.message : '请求体无法解析' });
      return;
    }
    const source = basename(asString(body.source).trim());
    const format = asString(body.format).trim().toLowerCase();
    if (!source || !format) {
      sendJson(res, 400, { error: 'params_required', message: '需要 source（产物文件名）与 format（docx/pdf/pptx/xlsx）' });
      return;
    }
    const abs = join(dir, source);
    // 源表常常在 uploads/：导出时允许从上传目录取源，避免用户先手工搬文件
    const fallback = join(rootFor(identity), 'uploads', source);
    const resolved = existsSync(abs) && statSync(abs).isFile() ? abs
      : existsSync(fallback) && statSync(fallback).isFile() ? fallback : '';
    if (!resolved) {
      sendJson(res, 404, { error: 'not_found', message: '产物里没有这个文件：' + source });
      return;
    }
    let outcome;
    try {
      outcome = await exportArtifact({
        source,
        text: readFileSync(resolved, 'utf8'),
        format,
        title: asString(body.title).trim(),
        workDir: workRoot,
      });
    } catch (err) {
      console.error('[artifacts] export failed', err);
      sendJson(res, 500, { error: 'export_failed', message: '导出异常，请稍后重试' });
      return;
    }
    if (!outcome.ok) {
      // 400 = 请求与源文件类型不匹配（可以改），502 = 转换链本身失败（如无浏览器出 PDF）
      sendJson(res, outcome.code === 'export_failed' ? 502 : 400, {
        error: outcome.code, message: outcome.note, exportable: outcome.allowed, source, format,
      });
      return;
    }
    const fileName = outcome.fileName;
    writeFileSync(join(dir, fileName), outcome.bytes);
    const stat = statSync(join(dir, fileName));
    sendJson(res, 200, {
      item: {
        name: fileName,
        size: stat.size,
        updatedAt: stat.mtimeMs,
        type: format,
        url: '/api/v1/artifacts/' + encodeURIComponent(fileName) + '/raw',
        exportable: [],
      },
      source, format, note: outcome.note, bytes: outcome.bytes.length, rows: outcome.rows, cols: outcome.cols,
    });
  });

  router.get('/api/v1/artifacts/:name/raw', ({ res, params, identity }) => {
    const dir = dirOf(identity);
    const safe = basename(params.name ?? '');
    // 工作台上传的文件落在 uploads/，同名的 HTML 预览也从这里兜底，避免 404
    const candidates = [join(dir, safe), join(rootFor(identity), 'uploads', safe)];
    const abs = safe ? candidates.find((p) => existsSync(p)) : undefined;
    if (!safe || !abs) {
      sendJson(res, 404, { error: 'not_found' });
      return;
    }
    const ext = extname(safe).toLowerCase();
    const type = CONTENT_TYPES[ext] ?? 'text/plain; charset=utf-8';
    const extra: Record<string, string> = {};
    if (ext === '.html') extra['Content-Security-Policy'] = SANDBOX_CSP;
    if (BINARY_EXT.has(ext)) {
      // 头字段只能是 ASCII：中文文件名按 RFC 6266 用 filename* 传，另给 ASCII 兜底名（否则 Node 直接 500）
      const asciiName = safe.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
      extra['Content-Disposition'] = 'attachment; filename="' + asciiName + "\"; filename*=UTF-8''" + encodeURIComponent(safe);
      sendBinary(res, 200, new Uint8Array(readFileSync(abs)), type, extra);
      return;
    }
    sendText(res, 200, readFileSync(abs, 'utf8'), type, extra);
  });
}
