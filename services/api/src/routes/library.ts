/** 资料库路由：列表（最近/收藏/产物/文档/对外链接/分组/回收站）+ 新建、上传、收藏、分组、回收、对外链接 */
import type { Router } from '../http/router.ts';
import type { Identity } from '../auth/service.ts';
import { asString, readBody, sendBinary, sendJson } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';
import { listLibrary, parseId } from '../library/items.ts';
import { exportPayload, MAX_BINARY_UPLOAD, readSearchableText, saveUploadBinary } from '../library/formats.ts';
import {
  createGroup, createLibraryItem, deleteGroup, purgeItem, renameGroup,
  restoreItem, setFavorite, setGroup, trashItem, uploadLibraryFile,
} from '../library/actions.ts';
import { readIndex } from '../library/store.ts';
import { registerLibraryShareRoutes } from './library-shares.ts';

export type WorkspacePicker = (identity: Identity | null) => string;

const MAX_BODY = 3 * 1024 * 1024;

/**
 * 资料库路由：列表（最近/收藏/产物/文档/对外链接/分组/回收站）+ 新建、上传、收藏、分组、回收、对外链接。
 * ownRootFor：当前用户的写根目录（未绑定时隔离到 users/<id>，各用户互不干扰）。
 * legacyRootFor：共享旧根目录，只按需「读」进来——旧数据不搬走，但任何人都不能改到它。
 */
export function registerLibraryRoutes(router: Router, ownRootFor: WorkspacePicker, legacyRootFor: WorkspacePicker, audit: AuditStore): void {
  const rootFor = (identity: Identity | null) => ownRootFor(identity);
  const legacyRoot = (identity: Identity | null) => legacyRootFor(identity);
  const actorOf = (identity: Identity | null) => ({
    id: identity?.userId ?? 'anonymous',
    name: identity?.name ?? '',
    role: identity?.role ?? 'anonymous',
  });

  /**
   * 条目归属校验：写动作只认「自己的」条目。
   *  - 条目带 ownerId（新数据）：必须等于当前用户，否则拒；
   *  - 条目无 ownerId（旧数据）：按「当前用户的工作区」归属判定——只有当用户绑定了工作区、
   *    且写根与共享旧根同处一个目录时，该工作区里的旧条目才归该用户；未绑定（隔离到
   *    users/<id>）的用户改不到共享旧根里的旧条目（保守：旧数据谁都不能乱改）。
   */
  const canModify = (identity: Identity | null, id: string): boolean => {
    const uid = identity?.userId ?? '';
    const ownRoot = rootFor(identity);
    const ownMeta = readIndex(ownRoot).items[id];
    if (ownMeta?.ownerId) return ownMeta.ownerId === uid;
    // 无归属的旧条目按「当前用户工作区」判定：写根与共享根同处一个目录（绑定态）时放行；
    // 未绑定而隔离到 users/<id> 的用户，写根不在共享旧根内，改不到共享旧条目（保守）
    if (ownMeta && !ownMeta.ownerId) return ownRoot === legacyRoot(identity);
    const legacyMeta = readIndex(legacyRoot(identity)).items[id];
    if (legacyMeta?.ownerId) return legacyMeta.ownerId === uid;
    if (legacyMeta && !legacyMeta.ownerId) return ownRoot === legacyRoot(identity);
    return false;
  };

  router.get('/api/v1/library', ({ res, query, identity }) => {
    const view = listLibrary(rootFor(identity), {
      section: (asString(query.get('section') ?? 'recent') as never) ?? 'recent',
      group: asString(query.get('group') ?? ''),
      scope: (asString(query.get('scope') ?? 'all') as never) ?? 'all',
      q: asString(query.get('q') ?? ''),
      type: asString(query.get('type') ?? ''),
      actorId: identity?.userId ?? '',
      limit: Number(query.get('limit') ?? 0) || undefined,
      // 旧共享根里的历史条目按需读进来（只读；写动作仍按 canModify 归属判定，不因看见而放行）
      extraRoot: rootFor(identity) === legacyRoot(identity) ? undefined : legacyRoot(identity),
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

  /** 归属闸：写动作只改「自己创建」的条目；改到别人的条目直接 403。非法 id 先行 400，不当越权处理 */
  const ownGuard = (identity: Identity | null, res: Parameters<typeof sendJson>[0], id: string): boolean => {
    if (!parseId(id)) {
      sendJson(res, 400, { error: 'bad_id', message: '资料库条目 id 格式不合法：' + id });
      return false;
    }
    if (!canModify(identity, id)) {
      sendJson(res, 403, { error: 'not_owner', message: '只能改动自己创建的资料条目' });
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

  /** 多格式上传：base64 原字节进来，原样落盘，再按格式抽取正文（抽不到不影响保存） */
  router.post('/api/v1/library/upload-file', async ({ req, res, identity }) => {
    if (!guard(identity, res)) return;
    // base64 会把体积放大约 1/3：按编码后的长度给上限，20MB 原文件才不会被 413 卡住
    const body = (await readBody(req, Math.ceil(MAX_BINARY_UPLOAD * 4 / 3) + 2 * 1024 * 1024)) as Record<string, unknown>;
    const name = asString(body.name);
    const data = asString(body.dataBase64);
    if (!name || !data) {
      sendJson(res, 400, { error: 'bad_body', message: '需要文件名与文件内容' });
      return;
    }
    const bytes = Buffer.from(data, 'base64');
    const outcome = saveUploadBinary(rootFor(identity), name, bytes, actorOf(identity));
    if ('error' in outcome) {
      sendJson(res, outcome.code === 'too_large' ? 413 : 400, { error: outcome.code ?? 'upload_failed', message: outcome.error });
      return;
    }
    audit.record({
      actor: actorOf(identity), action: 'library.uploadFile', target: outcome.item.name, outcome: 'ok',
      detail: { bytes: outcome.item.size, extract: outcome.extract.status },
    });
    sendJson(res, 201, {
      item: outcome.item,
      extract: { status: outcome.extract.status, note: outcome.extract.note, chars: outcome.extract.text.length },
    });
  });

  /** 导出：把原件按下载交回去，二进制安全，不转码 */
  router.get('/api/v1/library/export', ({ res, query, identity }) => {
    const id = asString(query.get('id') ?? '');
    // 列表会把共享旧根里的条目一并读出来，所以导出/取正文也要跟着回落，否则「看得见导不出」
    const own = rootFor(identity);
    let payload = exportPayload(own, id);
    if ('error' in payload) {
      const legacy = legacyRoot(identity);
      if (legacy && legacy !== own) payload = exportPayload(legacy, id);
    }
    if ('error' in payload) {
      sendJson(res, 404, { error: 'not_found', message: payload.error });
      return;
    }
    sendBinary(res, 200, payload.bytes, payload.mime, {
      'content-disposition': 'attachment; filename="' + encodeURIComponent(payload.name) + '"',
    });
  });

  /** 可检索正文：预览与「加入检索库」都用它；抽不到就把原因带回去，不假装有内容 */
  router.get('/api/v1/library/text', ({ res, query, identity }) => {
    const id = asString(query.get('id') ?? '');
    const own = rootFor(identity);
    let outcome = readSearchableText(own, id);
    if ('error' in outcome) {
      const legacy = legacyRoot(identity);
      if (legacy && legacy !== own) outcome = readSearchableText(legacy, id);
    }
    if ('error' in outcome) {
      sendJson(res, 404, { error: 'not_found', message: outcome.error });
      return;
    }
    sendJson(res, 200, { name: outcome.name, text: outcome.extract.text, status: outcome.extract.status, note: outcome.extract.note });
  });

  router.post('/api/v1/library/favorite', async ({ req, res, identity }) => {
    if (!guard(identity, res)) return;
    const body = await bodyOf(req);
    const id = asString(body?.id);
    if (!ownGuard(identity, res, id)) return;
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
    if (!ownGuard(identity, res, id)) return;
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
    if (!ownGuard(identity, res, id)) return;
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
    if (!ownGuard(identity, res, id)) return;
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
    if (!ownGuard(identity, res, id)) return;
    if (!purgeItem(rootFor(identity), id)) {
      sendJson(res, 404, { error: 'not_found', message: '只有回收站里的文件能永久删除：' + id });
      return;
    }
    audit.record({ actor: actorOf(identity), action: 'library.purge', target: id, outcome: 'ok' });
    sendJson(res, 200, { ok: true, id });
  });

  registerLibraryShareRoutes(router, { rootFor, legacyRoot, actorOf, canModify, guard, ownGuard, bodyOf }, audit);
}