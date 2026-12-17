/** 资料库对外链接与打开记录：分享、撤销、匿名只读访问（从 library.ts 拆出，避免单文件过长） */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Router } from '../http/router.ts';
import type { Identity } from '../auth/service.ts';
import { asString, readBody, sendJson, sendText } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';
import { createShare, listShares, readShared, revokeShare } from '../library/shares.ts';
import { readIndex } from '../library/store.ts';
import { markOpened } from '../library/actions.ts';


/** 列用户隔离根目录；不存在/不是目录就返回空，不抛错拖垮只读接口 */
function readdirSafe(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
}

export interface LibraryDeps {
  rootFor: (identity: Identity | null) => string;
  legacyRoot: (identity: Identity | null) => string;
  actorOf: (identity: Identity | null) => { id: string; name: string; role: string };
  canModify: (identity: Identity | null, id: string) => boolean;
  guard: (identity: Identity | null, res: Parameters<typeof sendJson>[0]) => boolean;
  ownGuard: (identity: Identity | null, res: Parameters<typeof sendJson>[0], id: string) => boolean;
  bodyOf: (req: Parameters<typeof readBody>[0]) => Promise<Record<string, unknown> | null>;
}

export function registerLibraryShareRoutes(router: Router, deps: LibraryDeps, audit: AuditStore): void {
  const { rootFor, legacyRoot, actorOf, canModify, guard, ownGuard, bodyOf } = deps;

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
    if (!ownGuard(identity, res, id)) return;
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
    // 撤销对外链接等同写操作：只认自己创建的链接（按记录里的条目归属判定）
    const ownIndex = readIndex(rootFor(identity));
    const shareRec = ownIndex.shares.find((s) => s.token === token && !s.revokedAt);
    if (shareRec && !canModify(identity, shareRec.id)) {
      sendJson(res, 403, { error: 'not_owner', message: '只能撤销自己创建条目的对外链接' });
      return;
    }
    if (!revokeShare(rootFor(identity), token)) {
      sendJson(res, 404, { error: 'not_found', message: '没有这个有效链接：' + token });
      return;
    }
    audit.record({ actor: actorOf(identity), action: 'library.share.revoke', target: token, outcome: 'ok' });
    sendJson(res, 200, { ok: true });
  });

  // 对外链接的只读读取：不登录也能看，但不列目录、不给二进制。
  // 链接记录可能落在任何用户隔离根（users/<id>）里，按「共享旧根 → 各用户根」逐根找，
  // 命中哪根就用哪根解析文件路径
  router.get('/api/v1/library/shared/:token', ({ res, params }) => {
    const baseRoot = legacyRoot(null);
    const candidateRoots = [baseRoot];
    for (const sub of readdirSafe(join(baseRoot, 'users'))) candidateRoots.push(join(baseRoot, 'users', sub));
    let found: ReturnType<typeof readShared> = { error: '链接不存在或已被删除', code: 'not_found' };
    for (const root of candidateRoots) {
      const outcome = readShared(root, params.token ?? '');
      // 只有「这条链接在这个根里查无记录」才继续找下一根；命中记录（含撤销/过期/文件没了）就以该根为准
      if (!('error' in outcome) || outcome.code !== 'not_found') { found = outcome; break; }
    }
    if ('error' in found) {
      sendJson(res, found.code === 'not_found' || found.code === 'gone' ? 404 : 410, { error: found.code, message: found.error });
      return;
    }
    const type = found.kind === 'html' ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8';
    const extra: Record<string, string> = found.kind === 'html'
      ? { 'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'" }
      : {};
    sendText(res, 200, found.text, type, extra);
  }, { public: true });
}
