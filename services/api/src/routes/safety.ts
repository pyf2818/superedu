/** 内容安全路由：词表可读、维护与裁决限管理/审计；裁决只记录人的结论。
 * 身份口径：操作人与角色一律取会话，请求里的 role/actorId 不再被信任 */
import type { ServerResponse } from 'node:http';
import type { UserRole } from '../../../../packages/sdk/src/index.ts';
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';
import type { LexiconLevel } from '../safety/lexicon.ts';
import type { ReviewItem, ReviewKind, ReviewStatus, SafetyStore } from '../safety/review.ts';

const MANAGER_ROLES = new Set(['org_admin', 'auditor']);
const REVIEW_KINDS: ReviewKind[] = ['kb-document', 'practice-set', 'plaza-post', 'plaza-comment'];

/** 复核裁决的下游联动（广场举报下架）：由 app 组装时注入，安全模块不反向依赖广场路由 */
export interface SafetyHooks {
  onDecided?: (item: ReviewItem, status: 'approved' | 'rejected', actorId: string) => void;
}

function sessionRole(identity: { role: UserRole } | null): UserRole {
  return identity?.role ?? 'teacher';
}

function denyIfNotManager(res: ServerResponse, role: UserRole): boolean {
  if (MANAGER_ROLES.has(role)) return false;
  sendJson(res, 403, { error: 'forbidden', message: '内容安全配置与复核只对 org_admin / auditor 开放' });
  return true;
}

function asLevel(value: string): LexiconLevel {
  return value === 'watch' ? 'watch' : 'block';
}

function asStatus(value: string): ReviewStatus | undefined {
  if (value === 'pending' || value === 'approved' || value === 'rejected') return value;
  return undefined;
}

export function registerSafetyRoutes(router: Router, safety: SafetyStore, audit: AuditStore, hooks: SafetyHooks = {}): void {
  /** 词表对所有角色可读：规则公开才谈得上合规自查；改词表仍限管理角色 */
  router.get('/api/v1/safety/lexicon', ({ res }) => {
    sendJson(res, 200, {
      rules: safety.state.lexicon.rules,
      watchThreshold: safety.state.lexicon.watchThreshold,
      note: 'block 命中即拦截；watch 命中达到阈值进入人工复核队列，不自动放行',
    });
  });

  router.post('/api/v1/safety/lexicon', async ({ req, res, identity }) => {
    const body = await readBody(req);
    const role = sessionRole(identity);
    if (denyIfNotManager(res, role)) return;
    const word = asString(body.word).trim();
    const outcome = safety.addRule({
      word,
      level: asLevel(asString(body.level, 'block')),
      reason: asString(body.reason),
    });
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role, name: identity?.name ?? '' },
      action: 'safety.lexicon.add',
      target: word,
      outcome: outcome.ok ? 'ok' : 'denied',
      detail: { level: asString(body.level, 'block'), message: outcome.message },
    });
    if (!outcome.ok) {
      sendJson(res, 400, { error: 'bad_rule', message: outcome.message });
      return;
    }
    sendJson(res, 201, { ok: true, rules: safety.state.lexicon.rules });
  });

  router.post('/api/v1/safety/lexicon/remove', async ({ req, res, identity }) => {
    const body = await readBody(req);
    const role = sessionRole(identity);
    if (denyIfNotManager(res, role)) return;
    const word = asString(body.word).trim();
    const removed = safety.removeRule(word);
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role, name: identity?.name ?? '' },
      action: 'safety.lexicon.remove',
      target: word,
      outcome: removed ? 'ok' : 'denied',
    });
    sendJson(res, removed ? 200 : 404, { ok: removed, rules: safety.state.lexicon.rules });
  });

  router.post('/api/v1/safety/threshold', async ({ req, res, identity }) => {
    const body = await readBody(req);
    const role = sessionRole(identity);
    if (denyIfNotManager(res, role)) return;
    const raw = Number(body.watchThreshold);
    if (!Number.isFinite(raw) || raw < 1) {
      sendJson(res, 400, { error: 'bad_threshold', message: '阈值需为不小于 1 的整数' });
      return;
    }
    const next = safety.setThreshold(raw);
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role, name: identity?.name ?? '' },
      action: 'safety.threshold',
      target: String(next),
      outcome: 'ok',
      detail: { watchThreshold: next },
    });
    sendJson(res, 200, { ok: true, watchThreshold: next });
  });

  router.get('/api/v1/safety/reviews', ({ res, query, identity }) => {
    const role = sessionRole(identity);
    if (denyIfNotManager(res, role)) return;
    const status = asStatus(query.get('status') ?? '') ?? 'pending';
    const rawKind = query.get('kind') ?? '';
    const kind = REVIEW_KINDS.includes(rawKind as ReviewKind) ? (rawKind as ReviewKind) : undefined;
    const items = safety.list({ status, ...(kind ? { kind } : {}) });
    sendJson(res, 200, { items, count: items.length, status, summary: safety.summary(), kinds: REVIEW_KINDS, note: 'kind=plaza-post/plaza-comment 为用户举报入队项；驳回即下架被举报内容，放行即举报不成立' });
  });

  router.get('/api/v1/safety/summary', ({ res, identity }) => {
    const role = sessionRole(identity);
    if (denyIfNotManager(res, role)) return;
    sendJson(res, 200, safety.summary());
  });

  router.post('/api/v1/safety/reviews/:id/decide', async ({ req, res, params, identity }) => {
    const body = await readBody(req);
    const role = sessionRole(identity);
    if (denyIfNotManager(res, role)) return;
    const status = asStatus(asString(body.status));
    if (status !== 'approved' && status !== 'rejected') {
      sendJson(res, 400, { error: 'bad_status', message: 'status 只能是 approved 或 rejected' });
      return;
    }
    const item = safety.decide(params.id ?? '', status, identity?.userId ?? 'anonymous', asString(body.note));
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role, name: identity?.name ?? '' },
      action: 'safety.review.decide',
      target: params.id ?? '',
      outcome: item ? 'ok' : 'denied',
      detail: { status, note: asString(body.note), kind: item?.kind, verdict: item?.verdict, refId: item?.refId, source: item?.source },
    });
    if (!item) { sendJson(res, 404, { error: 'not_found', message: '复核项不存在' }); return; }
    // 广场举报项：把结论回写到被举报对象（驳回＝下架，放行＝保留），结果一并返回，不静默处置
    hooks.onDecided?.(item, status, identity?.userId ?? 'anonymous');
    sendJson(res, 200, { item, summary: safety.summary() });
  });
}
