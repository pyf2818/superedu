/** 文档路由：办公 Agent 右侧编辑器的读写入口（读 → 编辑 → 写回工作区） */
import type { Router } from '../http/router.ts';
import type { Identity } from '../auth/service.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { describeDoc, listDocs, saveDoc, type DocSaveInput } from '../office/docs.ts';
import type { AuditStore } from '../audit/store.ts';

export type WorkspacePicker = (identity: Identity | null) => string;

const MAX_GRID_ROWS = 500;
const MAX_GRID_COLS = 40;
const MAX_TEXT = 1024 * 1024;

function clampGrid(grid: unknown): string[][] | null {
  if (!Array.isArray(grid)) return null;
  const rows = grid.slice(0, MAX_GRID_ROWS).map((row) => {
    const cells = Array.isArray(row) ? row : [];
    return cells.slice(0, MAX_GRID_COLS).map((cell) => asString(cell).slice(0, 2000));
  });
  return rows;
}

export function registerDocRoutes(router: Router, rootFor: WorkspacePicker, audit: AuditStore): void {
  // 文件清单：给编辑器左栏用，只列真正可编辑的格式
  router.get('/api/v1/docs', ({ res, identity }) => {
    const items = listDocs(rootFor(identity));
    sendJson(res, 200, { items, count: items.length });
  });

  // 读一份：返回 kind，前端据此选表格 / Markdown / HTML 编辑器
  router.get('/api/v1/docs/item', ({ res, query, identity }) => {
    const name = asString(query.get('name') ?? '').trim();
    if (!name) {
      sendJson(res, 400, { error: 'params_required', message: '需要 name（文件名）' });
      return;
    }
    const view = describeDoc(rootFor(identity), name);
    if (!view) {
      sendJson(res, 404, { error: 'not_found', message: '工作区里没有这个文件，或格式不支持编辑：' + name });
      return;
    }
    sendJson(res, 200, { item: view });
  });

  // 写回：文本类传 text，表格类传 grid；docx 按 Markdown 重建
  router.post('/api/v1/docs/save', async ({ req, res, identity }) => {
    if (identity?.readOnly) {
      sendJson(res, 403, { error: 'read_only', message: '当前账号是只读账号，不能修改工作区文件' });
      return;
    }
    let body: Record<string, unknown>;
    try {
      body = await readBody(req, MAX_TEXT);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_body', message: err instanceof Error ? err.message : '请求体无法解析' });
      return;
    }
    const name = asString(body.name ?? '').trim();
    if (!name) {
      sendJson(res, 400, { error: 'params_required', message: '需要 name（文件名）' });
      return;
    }
    const grid = clampGrid(body.grid);
    const input: DocSaveInput = {
      name,
      sheetName: asString(body.sheetName ?? '').trim() || undefined,
      text: typeof body.text === 'string' ? body.text : undefined,
      grid: grid ?? undefined,
    };
    if (input.text === undefined && input.grid === undefined) {
      sendJson(res, 400, { error: 'params_required', message: '需要 text（文本内容）或 grid（二维表）' });
      return;
    }
    const outcome = saveDoc(rootFor(identity), input);
    if ('error' in outcome) {
      sendJson(res, 400, { error: 'save_failed', message: outcome.error });
      return;
    }
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'teacher', name: identity?.name },
      action: 'doc.save',
      target: outcome.name,
      outcome: 'ok',
      detail: { kind: outcome.kind, bytes: outcome.size },
    });
    sendJson(res, 200, { item: outcome, note: '已写回工作区；Agent 之后的读取看到的是新内容。' });
  });
}