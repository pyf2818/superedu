/** 产物路由：列表 + 原文预览 + 文档格式导出；HTML 以 CSP sandbox 头返回，防止生成内容取得同源能力 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import type { Router } from '../http/router.ts';
import { sendBinary, sendJson, sendText, asString, readBody } from '../http/respond.ts';
import { groupVersions, isTextArtifact, lineDiff, readArtifact } from '../artifacts/versions.ts';
import { convertText, detectKind, exportableFormats, OFFICE_FORMATS, type OfficeFormat } from '../../../../agent-runtime/src/index.ts';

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

export function registerArtifactRoutes(router: Router, workspaceRoot: string): void {
  const dir = join(workspaceRoot, 'artifacts');

  // 版本分组：同一基名的多次产出放在一起，供「产物版本对比」选择
  router.get('/api/v1/artifacts/versions', ({ res, query }) => {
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
  router.get('/api/v1/artifacts/diff', ({ res, query }) => {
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

  router.get('/api/v1/artifacts', ({ res }) => {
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
        exportable: exportableFormats(detectKind(name)),
      };
    });
    sendJson(res, 200, { items: items.sort((a, b) => b.updatedAt - a.updatedAt), count: items.length, downloadable: [...BINARY_EXT] });
  });

  // 文档格式导出：教案 .md → PDF/Word、课件 .html → PDF、表格 → Excel。
  // 与 Agent 侧 office.export 共用同一份转换实现，避免两条链路行为不一致。
  router.post('/api/v1/artifacts/export', async ({ res, req }) => {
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
    if (!OFFICE_FORMATS.includes(format as OfficeFormat)) {
      sendJson(res, 400, { error: 'bad_format', message: '不支持的格式：' + format + '（可用 ' + OFFICE_FORMATS.join('/') + '）' });
      return;
    }
    const abs = join(dir, source);
    if (!existsSync(abs) || !statSync(abs).isFile()) {
      sendJson(res, 404, { error: 'not_found', message: '产物里没有这个文件：' + source });
      return;
    }
    const kind = detectKind(source);
    const allowed = exportableFormats(kind);
    if (!allowed.includes(format as OfficeFormat)) {
      sendJson(res, 400, {
        error: 'unsupported_convert',
        message: '「' + kind + '」源文件只能导出为：' + (allowed.join('/') || '（不支持导出）'),
        exportable: allowed,
      });
      return;
    }
    const title = asString(body.title).trim() || basename(source, extname(source));
    let outcome;
    try {
      outcome = await convertText({ text: readFileSync(abs, 'utf8'), name: abs, format: format as OfficeFormat, title, workDir: workspaceRoot });
    } catch (err) {
      sendJson(res, 500, { error: 'export_failed', message: '导出异常：' + (err instanceof Error ? err.message : String(err)) });
      return;
    }
    if (!outcome.ok) {
      sendJson(res, 502, { error: 'export_failed', message: outcome.note, source, format });
      return;
    }
    const fileName = basename(source, extname(source)) + '.' + format;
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
      source, format, note: outcome.note, bytes: outcome.bytes.length,
    });
  });

  router.get('/api/v1/artifacts/:name/raw', ({ res, params }) => {
    const safe = basename(params.name ?? '');
    const abs = join(dir, safe);
    if (!safe || !existsSync(abs)) {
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
