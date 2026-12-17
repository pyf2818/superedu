/** 广场举报：登记入队 + 供复核人参考的词表旁证；是否下架只由人工裁决决定 */
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { find, findComment, load, pendingReport, save, type StoredReport } from './plaza-store.ts';
import { viewerOf } from './plaza-identity.ts';
import type { SafetyStore } from '../safety/review.ts';

const MANAGER_ROLES = new Set(['org_admin', 'auditor']);
const REASON_MIN = 4;
const REASON_MAX = 200;

export function registerPlazaReportRoutes(router: Router, workspaceRoot: string, safety: SafetyStore): void {
  /** 举报：不自动下架，只入内容安全复核队列；同一人对同一对象不能重复举报 */
  router.post('/api/v1/plaza/reports', async ({ req, res, identity }) => {
    const body = await readBody(req);
    const viewerRef = viewerOf(identity, res);
    if (!viewerRef) return;
    const targetType = asString(body.targetType) === 'comment' ? 'comment' : 'post';
    const targetId = asString(body.targetId).trim();
    const reason = asString(body.reason).trim();
    if (!targetId) {
      sendJson(res, 400, { error: 'params_required', message: '需要 targetType 与 targetId' });
      return;
    }
    if (reason.length < REASON_MIN || reason.length > REASON_MAX) {
      sendJson(res, 400, { error: 'bad_reason', message: '举报理由需 ' + REASON_MIN + '–' + REASON_MAX + ' 个字，便于复核人判断' });
      return;
    }
    const state = load(workspaceRoot);
    const comment = targetType === 'comment' ? findComment(state, targetId) : undefined;
    const post = targetType === 'post' ? find(state, targetId) : find(state, comment?.postId ?? '');
    if (!post || (targetType === 'comment' && !comment)) {
      sendJson(res, 404, { error: 'not_found', message: '被举报内容不存在或已删除' });
      return;
    }
    const owner = targetType === 'post' ? post.author.id : (comment?.author.id ?? '');
    if (owner === viewerRef.id) {
      sendJson(res, 400, { error: 'self_report', message: '不能举报自己发布的内容' });
      return;
    }
    const existing = pendingReport(state, viewerRef.id, targetId);
    if (existing) {
      sendJson(res, 400, { error: 'duplicate_report', message: '你已经举报过这条内容，复核队列里有待处理单：' + existing.reviewId });
      return;
    }
    const text = targetType === 'post' ? post.title + '\n' + post.body : (comment?.body ?? '');
    const review = safety.enqueueReport({
      kind: targetType === 'post' ? 'plaza-post' : 'plaza-comment',
      refId: targetId,
      title: targetType === 'post' ? post.title : '评论：' + (comment?.body ?? '').slice(0, 20),
      ownerId: owner,
      role: targetType === 'post' ? post.author.role : (comment?.author.role ?? ''),
      text,
      reporterId: viewerRef.id,
      reason,
    });
    const report: StoredReport = {
      id: 'rp-' + Date.now().toString(36),
      targetType,
      targetId,
      postId: post.id,
      reporterId: viewerRef.id,
      reporterName: viewerRef.name,
      reason,
      at: Date.now(),
      reviewId: review.id,
      status: 'pending',
    };
    state.reports.unshift(report);
    save(workspaceRoot, state);
    sendJson(res, 201, {
      report,
      reviewId: review.id,
      hits: review.hits,
      note: review.hits.length
        ? '举报已进入人工复核队列；顺带命中了内容安全词表，命中词一并交给复核人'
        : '举报已进入人工复核队列；本次未命中内容安全词表，由复核人判断',
    });
  });

  /** 举报查询：普通角色只看自己提交的，管理/审计可看全部 */
  router.get('/api/v1/plaza/reports', ({ res, query, identity }) => {
    const viewerRef = viewerOf(identity, res);
    if (!viewerRef) return;
    const all = query.get('all') === '1';
    if (all && !MANAGER_ROLES.has(identity?.role ?? '')) {
      // 查全部举报是审核动作：普通角色只能看自己提交的
      sendJson(res, 403, { error: 'forbidden', message: '查看全部举报只对管理/审计角色开放' });
      return;
    }
    const state = load(workspaceRoot);
    const items = state.reports
      .filter((r) => all || r.reporterId === viewerRef.id)
      .sort((a, b) => b.at - a.at)
      .slice(0, 50);
    sendJson(res, 200, { items, count: items.length, pending: items.filter((r) => r.status === 'pending').length });
  });
}