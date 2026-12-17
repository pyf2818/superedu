/**
 * 知识库路由：检索前先做权限过滤（学生端只能看到 public 库与自己上传的私有库）。
 * 身份口径（M4 统一认证起）：role/ownerId 一律由会话推导；请求里若仍带 role/ownerId，
 * 只允许与会话一致，否则 403 identity_mismatch —— 不匹配不静默降级。
 */
import type { Citation } from '../../../../packages/sdk/src/index.ts';
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { scopedOrReject, sideOf } from '../http/identity.ts';
import type { KnowledgeService } from '../kb/service.ts';
import { precheck, type SafetyStore } from '../safety/review.ts';

export function registerKbRoutes(router: Router, kb: KnowledgeService, safety: SafetyStore): void {
  router.get('/api/v1/kb/bases', ({ res, query, identity }) => {
    const scope = scopedOrReject(identity, res, { role: query.get('role'), ownerId: query.get('ownerId') });
    if (!scope) return;
    sendJson(res, 200, { role: scope.role, items: kb.visibleBases(scope.role, scope.ownerId), stats: kb.stats() });
  });

  router.get('/api/v1/kb/documents', ({ res, query, identity }) => {
    const scope = scopedOrReject(identity, res, { role: query.get('role'), ownerId: query.get('ownerId') });
    if (!scope) return;
    const baseId = query.get('baseId') ?? undefined;
    // 文档列表同样按可见性过滤：学生不能通过 baseId 读教师私有库
    const visible = kb.visibleBases(scope.role, scope.ownerId).map((b) => b.id);
    const items = kb.docs(baseId).filter((doc) => visible.includes(doc.baseId)).map((doc) => ({
      id: doc.id,
      baseId: doc.baseId,
      title: doc.title,
      mime: doc.mime,
      size: doc.size,
      preview: doc.text.slice(0, 240),
    }));
    sendJson(res, 200, { items });
  });

  router.post('/api/v1/kb/documents', async ({ req, res, identity }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null, ownerId: asString(body.ownerId) || null });
    if (!scope) return;
    const side = sideOf(scope.role);
    const title = asString(body.title, '未命名文档');
    const text = asString(body.text);
    if (!text.trim()) {
      sendJson(res, 400, { error: 'text_required' });
      return;
    }
    // 学生上传一律落到自己的私有库；教师只能写自己可见的库（防止越权写入他人私有库）
    const requested = asString(body.baseId, '');
    const usable = kb.visibleBases(scope.role, scope.ownerId).map((b) => b.id);
    const baseId = side === 'student'
      ? kb.ensurePersonalBase(scope.ownerId, scope.role).id
      : (requested && usable.includes(requested) ? requested : kb.ensurePersonalBase(scope.ownerId, scope.role).id);
    if (side === 'teacher' && requested && !usable.includes(requested)) {
      sendJson(res, 403, { error: 'base_forbidden', message: '只能写入自己可见的知识库' });
      return;
    }
    // 入库前预审：block 直接拦截并进复核队列；watch 命中达阈值时仍入库但标记待复核
    const verdict = precheck(safety, { kind: 'kb-document', title, ownerId: scope.ownerId, role: side, text: title + '\n' + text });
    if (verdict.action === 'block') {
      sendJson(res, 409, {
        error: 'content_blocked',
        message: '内容命中不可放行词条（' + verdict.hits.map((h) => h.word).join('、') + '），已进入人工复核队列；请修改后重新上传',
        reviewId: verdict.item?.id ?? '',
        hits: verdict.hits,
      });
      return;
    }
    const result = kb.ingest({ baseId, title, text, mime: asString(body.mime, 'text/markdown') });
    sendJson(res, 201, {
      ...result,
      baseId,
      stats: kb.stats(),
      ...(verdict.action === 'review' ? { review: { id: verdict.item?.id ?? '', status: 'pending', hits: verdict.hits } } : {}),
    });
  });

  /** 单篇原文：同样按可见性过滤——学生拿别人私有库的 docId 直接读会被拒（404 而非泄露存在性） */
  router.get('/api/v1/kb/documents/:id', ({ res, params, query, identity }) => {
    const scope = scopedOrReject(identity, res, { role: query.get('role'), ownerId: query.get('ownerId') });
    if (!scope) return;
    const visible = kb.visibleBases(scope.role, scope.ownerId).map((b) => b.id);
    const doc = kb.docs().find((d) => d.id === params.id && visible.includes(d.baseId));
    if (!doc) {
      sendJson(res, 404, { error: 'not_found', message: '文档不存在或当前身份不可见' });
      return;
    }
    sendJson(res, 200, {
      doc: { id: doc.id, baseId: doc.baseId, title: doc.title, mime: doc.mime, size: doc.size, text: doc.text },
    });
  });

  router.get('/api/v1/kb/search', async ({ res, query, identity }) => {
    const scope = scopedOrReject(identity, res, { role: query.get('role'), ownerId: query.get('ownerId') });
    if (!scope) return;
    const q = query.get('q') ?? '';
    const requested = (query.get('baseIds') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const topK = Math.min(Math.max(Number(query.get('topK') ?? 5) || 5, 1), 20);
    const visible = kb.visibleBases(scope.role, scope.ownerId).map((b) => b.id);
    const baseIds = requested.length ? requested.filter((id) => visible.includes(id)) : visible;
    const items: Citation[] = await kb.search(q, { baseIds, topK });
    sendJson(res, 200, { query: q, role: scope.role, scopedBases: baseIds, items });
  });
}