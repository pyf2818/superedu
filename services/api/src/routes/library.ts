/** 资料库路由：列表（最近/收藏/产物/文档/对外链接/分组/回收站）+ 新建、上传、收藏、分组、回收、对外链接 */
import type { Router } from '../http/router.ts';
import type { Identity } from '../auth/service.ts';
import { asString, readBody, sendJson, sendText } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';
import { listLibrary } from '../library/items.ts';
import {
  createGroup, createLibraryItem, deleteGroup, markOpened, purgeItem, renameGroup,
  restoreItem, setFavorite, setGroup, trashItem, uploadLibraryFile,
} from '../library/actions.ts';
import { createShare, listShares, readShared, revokeShare } from '../library/shares.ts';

export type WorkspacePicker = (identity: Identity | null) => string;

const MAX_BODY = 3 * 1024 * 1024;

export function registerLibraryRoutes(router: Router, rootFor: WorkspacePicker, audit: AuditStore): void {
  const actorOf = (identity: Identity | null) => ({
    id: identity?.userId ?? 'anonymous',
    name: identity?.name ?? '',
    role: identity?.role ?? 'anonymous',
  });

  router.get('/api/v1/library', ({ res, query, identity }) => {
    const view = listLibrary(rootFor(identity), {
      section: (asString(query.get('section') ?? 'recent') as never) ?? 'recent',
      group: asString(query.get('group') ?? ''),
      scope: (asString(query.get('scope') ?? 'all') as never) ?? 'all',
      q: asString(query.get('q') ?? ''),
      type: asString(query.get('type') ?? ''),
      actorId: identity?.userId ?? '',
      limit: Number(query.get('limit') ?? 0) || undefined,
    });
    sendJson(res, 200, view);
  });

  const guard = (identity: Identity | null, res: Parameters<typeof sendJson>[0]): boolean => {
    if (identity?.readOnly) {
      sendJson(res, 403, { error: 'read_only', message: '当前账号是只读账号，不能改动资料库' });
      return false;
    }
    return true;
  };

  const bodyOf = async (req: Parameters<typeof readBody>[0]): Promise<Record<string, unknown> | null> => {
    try {
      return await readBody(req, MAX_BODY);
    } catch {
      return null;
    }
  };

  router.post('/api/v1/library/docs', async ({ req, res, identity }) => {
    if (!guard(identity, res)) return;
    const body = await bodyOf(req);
    if (!body) {
      sendJson(res, 400, { error: 'bad_body', message: '请求体无法解析' });
      return;
    }
    const kind = asString(body.kind) === 'sheet' ? 'sheet' : 'doc';
    const outcome = createLibraryItem(rootFor(identity), kind, asString(body.name), actorOf(identity));
    if ('error' in outcome) {
      sendJson(res, 400, { error: 'create_failed', message: outcome.error });
      return;
    }
    audit.record({ actor: actorOf(identity), action: 'library.create', target: outcome.item.name, outcome: 'ok', detail: { kind, id: outcome.item.id } });
    sendJson(res, 201, { item: outcome.item });
  });

  router.post('/api/v1/library/upload', async ({ req, res, identity }) => {
    if (!guard(identity, res)) return;
    const body = await bodyOf(req);
    if (!body) {
      sendJson(res, 400, { error: 'bad_body', message: '请求体无法解析' });
      return;
    }
    const outcome = uploadLibraryFile(rootFor(identity), asString(body.name), asString(body.text), actorOf(identity));
    if ('error' in outcome) {
      sendJson(res, outcome.code === 'too_large' ? 413 : 400, { error: outcome.code ?? 'upload_failed', message: outcome.error });
      return;
    }
    audit.record({
      actor: actorOf(identity), action: 'library.upload', target: outcome.item.name, outcome: 'ok',
      detail: { id: outcome.item.id, bytes: outcome.item.size, overwritten: outcome.overwritten },
    });
    sendJson(res, 201, { item: outcome.item, overwritten: outcome.overwritten });
  });

  router.post('/api/v1/library/favorite', async ({ req, res, identity }) => {
    if (!guard(identity, res)) return;
    const body = await bodyOf(req);
    const id = asString(body?.id);
    const ok = setFavorite(rootFor(identity), id, body?.favorite !== false);
    if (!ok) {
      sendJson(res, 404, { error: 'not_found', message: '资料库里没有这个文件：' + id });
      return;
    }
    audit.record({ actor: actorOf(identity), action: 'library.favorite', target: id, outcome: 'ok', detail: { favorite: body?.favorite !== false } });
    sendJson(res, 200, { ok: true, id, favorite: body?.favorite !== false });
  });

  router.post('/api/v1/library/group', async ({ req, res, identity }) => {
    if (!guard(identity, res)) return;
    const body = await bodyOf(req);
    const id = asString(body?.id);
    const ok = setGroup(rootFor(identity), id, asString(body?.group));
    if (!ok) {
      sendJson(res, 404, { error: 'not_found', message: '资料库里没有这个文件：' + id });
      return;
    }
    audit.record({ actor: actorOf(identity), action: 'library.group', target: id, outcome: 'ok', detail: { group: asString(body?.group) } });
    sendJson(res, 200, { ok: true, id, group: asString(body?.group) });
  });

  router.post('/api/v1/library/groups', async ({ req, res, identity }) => {
    if (!guard(identity, res)) return;
    const body = await bodyOf(req);
    const action = asString(body?.action ?? 'create');
    const root = rootFor(identity);
    if (action === 'create') {
      const outcome = createGroup(root, asString(body?.name));
      if ('error' in outcome) {
        sendJson(res, 400, { error: 'bad_group', message: outcome.error });
        return;
      }
      sendJson(res, 201, { name: outcome.name });
      return;
    }
    const name = asString(body?.name);
    if (!name) {
      sendJson(res, 400, { error: 'params_required', message: '需要 name（分组名）' });
      return;
    }
    if (action === 'rename') {
      const to = asString(body?.to);
      if (!renameGroup(root, name, to)) {
        sendJson(res, 400, { error: 'rename_failed', message: '分组重命名失败：' + name });
        return;
      }
      sendJson(res, 200, { from: name, to });
      return;
    }
    deleteGroup(root, name);
    audit.record({ actor: actorOf(identity), action: 'library.group.delete', target: name, outcome: 'ok' });
    sendJson(res, 200, { deleted: name });
  });

  router.post('/api/v1/library/trash', async ({ req, res, identity }) => {
    if (!guard(identity, res)) return;
    const body = await bodyOf(req);
    const id = asString(body?.id);
    if (!trashItem(rootFor(identity), id)) {
      sendJson(res, 404, { error: 'not_found', message: '没有可移入回收站的文件：' + id });
      return;
    }
    audit.record({ actor: actorOf(identity), action: 'library.trash', target: id, outcome: 'ok' });
    sendJson(res, 200, { ok: true, id });
  });

  router.post('/api/v1/library/restore', async ({ req, res, identity }) => {
    if (!guard(identity, res)) return;
    const body = await bodyOf(req);
    const id = asString(body?.id);
    if (!restoreItem(rootFor(identity), id)) {
      sendJson(res, 404, { error: 'not_found', message: '回收站里没有这个文件：' + id });
      return;
    }
    audit.record({ actor: actorOf(identity), action: 'library.restore', target: id, outcome: 'ok' });
    sendJson(res, 200, { ok: true, id });
  });

  router.post('/api/v1/library/purge', async ({ req, res, identity }) => {
    if (!guard(identity, res)) return;
    const body = await bodyOf(req);
    const id = asString(body?.id);
    if (!purgeItem(rootFor(identity), id)) {
      sendJson(res, 404, { error: 'not_found', message: '只有回收站里的文件能永久删除：' + id });
      return;
    }
    audit.record({ actor: actorOf(identity), action: 'library.purge', target: id, outcome: 'ok' });
    sendJson(res, 200, { ok: true, id });
  });

  router.post('/api/v1/library/open', async ({ req, res, identity }) => {
    const body = await bodyOf(req);
    const id = asString(body?.id);
    const ok = markOpened(rootFor(identity), id);
    sendJson(res, ok ? 200 : 404, ok ? { ok: true, id } : { error: 'not_found', message: '没有这个文件：' + id });
  });

  router.get('/api/v1/library/shares', ({ res, query, identity }) => {
    const id = asString(query.get('id') ?? '');
    sendJson(res, 200, { items: listShares(rootFor(identity), id || undefined) });
  });

  router.post('/api/v1/library/share', async ({ req, res, identity }) => {
    if (!guard(identity, res)) return;
    const body = await bodyOf(req);
    const id = asString(body?.id);
    const days = Number(body?.days ?? 0) || 0;
    const outcome = createShare(rootFor(identity), id, days);
    if ('error' in outcome) {
      sendJson(res, outcome.code === 'not_found' ? 404 : 400, { error: outcome.code ?? 'share_failed', message: outcome.error });
      return;
    }
    audit.record({ actor: actorOf(identity), action: 'library.share', target: id, outcome: 'ok', detail: { days } });
    sendJson(res, 201, { token: outcome.token, url: '/api/v1/library/shared/' + outcome.token, expiresAt: outcome.expiresAt });
  });

  router.post('/api/v1/library/share/revoke', async ({ req, res, identity }) => {
    if (!guard(identity, res)) return;
    const body = await bodyOf(req);
    const token = asString(body?.token);
    if (!revokeShare(rootFor(identity), token)) {
      sendJson(res, 404, { error: 'not_found', message: '没有这个有效链接：' + token });
      return;
    }
    audit.record({ actor: actorOf(identity), action: 'library.share.revoke', target: token, outcome: 'ok' });
    sendJson(res, 200, { ok: true });
  });

  // 对外链接的只读读取：不登录也能看，但不列目录、不给二进制
  router.get('/api/v1/library/shared/:token', ({ res, params, identity }) => {
    const outcome = readShared(rootFor(identity), params.token ?? '');
    if ('error' in outcome) {
      sendJson(res, outcome.code === 'not_found' || outcome.code === 'gone' ? 404 : 410, { error: outcome.code, message: outcome.error });
      return;
    }
    const type = outcome.kind === 'html' ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8';
    const extra: Record<string, string> = outcome.kind === 'html'
      ? { 'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'" }
      : {};
    sendText(res, 200, outcome.text, type, extra);
  }, { public: true });
}