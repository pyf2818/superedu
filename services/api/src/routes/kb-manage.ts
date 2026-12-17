/**
 * 知识库管理：建库 / 改可见性 / 删文档。
 * 写操作一律先做归属校验，越权返回 403 而不是静默成功；
 * 归属主体来自会话（owner = 登录人），请求里带的 role 只能与会话一致。
 */
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { scopedOrReject, sideOf } from '../http/identity.ts';
import type { KnowledgeService } from '../kb/service.ts';
import type { AuditStore } from '../audit/store.ts';

export function registerKbManageRoutes(router: Router, kb: KnowledgeService, audit: AuditStore): void {
  router.post('/api/v1/kb/bases', async ({ req, res, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const role = sideOf(scope.role);
    const name = asString(body.name).trim();
    if (name.length < 2) {
      sendJson(res, 400, { error: 'bad_name', message: '库名至少 2 个字' });
      return;
    }
    // 新建库默认私有：公开必须是教师的主动动作，不能靠默认值泄漏
    const visibility = asString(body.visibility) === 'public' ? 'public' : 'private';
    if (visibility === 'public' && role !== 'teacher') {
      sendJson(res, 403, { error: 'forbidden', message: '学生不能创建公开库' });
      return;
    }
    const course = asString(body.course).trim();
    const base = kb.createBase({ name, ownerId: scope.ownerId, visibility, ...(course ? { course } : {}) });
    audit.record({
      actor: { id: scope.ownerId, role: scope.role, name: scope.identity.name },
      action: 'kb.base.create',
      target: base.id,
      outcome: 'ok',
      detail: { name, visibility, course: course || undefined },
    });
    sendJson(res, 201, { base, stats: kb.stats() });
  });

  router.post('/api/v1/kb/bases/:id/visibility', async ({ req, res, params, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const role = sideOf(scope.role);
    const next = asString(body.visibility) === 'public' ? 'public' : 'private';
    if (next === 'public' && role !== 'teacher') {
      sendJson(res, 403, { error: 'forbidden', message: '只有教师能把库公开给学生' });
      return;
    }
    const base = kb.setVisibility(params.id ?? '', next, scope.ownerId);
    if (!base) {
      // 越权尝试同样入审计：这是最需要留痕的一类事件
      audit.record({
        actor: { id: scope.ownerId, role: scope.role, name: scope.identity.name },
        action: 'kb.visibility',
        target: params.id ?? '',
        outcome: 'denied',
        detail: { requested: next },
      });
      sendJson(res, 403, { error: 'forbidden', message: '只能调整自己创建的库' });
      return;
    }
    audit.record({
      actor: { id: scope.ownerId, role: scope.role, name: scope.identity.name },
      action: 'kb.visibility',
      target: base.id,
      outcome: 'ok',
      detail: { visibility: next },
    });
    sendJson(res, 200, { base, stats: kb.stats() });
  });

  router.post('/api/v1/kb/documents/:id/remove', async ({ req, res, params, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const ok = kb.removeDoc(params.id ?? '', scope.ownerId);
    audit.record({
      actor: { id: scope.ownerId, role: scope.role, name: scope.identity.name },
      action: 'kb.doc.remove',
      target: params.id ?? '',
      outcome: ok ? 'ok' : 'denied',
    });
    if (!ok) {
      sendJson(res, 403, { error: 'forbidden', message: '只能删除自己库里的文档' });
      return;
    }
    sendJson(res, 200, { removed: true, docId: params.id, stats: kb.stats() });
  });

  router.post('/api/v1/kb/bases/:id/remove', async ({ req, res, params, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const ok = kb.removeBase(params.id ?? '', scope.ownerId);
    audit.record({
      actor: { id: scope.ownerId, role: scope.role, name: scope.identity.name },
      action: 'kb.base.remove',
      target: params.id ?? '',
      outcome: ok ? 'ok' : 'denied',
    });
    if (!ok) {
      // 越权/不存在同样入审计，且不静默成功
      sendJson(res, 404, { error: 'not_found', message: '知识库不存在' });
      return;
    }
    sendJson(res, 200, { removed: true, baseId: params.id, stats: kb.stats() });
  });
}