/**
 * 练习路由：取题 / 提交判定 / 错题本 / 学习报告 / 教师建集。
 * 身份口径（统一认证起）：role/ownerId 一律由会话推导；请求里带的同名参数只允许与会话一致，
 * 不一致返回 403 identity_mismatch。业务上只分教师侧与学生侧，管理与审计角色按教师侧处理。
 */
import type { ServerResponse } from 'node:http';
import type { PracticeRole, QuestionDifficulty, QuestionType } from '../../../../packages/sdk/src/index.ts';
import type { Router } from '../http/router.ts';
import { asString, asStringArray, readBody, sendJson } from '../http/respond.ts';
import { scopedOrReject, sideOf } from '../http/identity.ts';
import type { Identity } from '../auth/service.ts';
import { createPracticeAuthoring, type RawQuestionInput } from '../practice/authoring.ts';
import type { PracticeService } from '../practice/service.ts';
import type { PracticeStore } from '../practice/store.ts';
import { readTutorActivity } from '../study/activity.ts';
import type { AuditStore } from '../audit/store.ts';
import type { SafetyStore } from '../safety/review.ts';
import { moderateSet } from '../practice/moderation.ts';

/** 练习侧身份：ownerId 恒为登录人本人，role 收敛为 teacher / student */
function practiceScope(
  identity: Identity | null | undefined,
  res: ServerResponse,
  claimed: { role?: string | null; ownerId?: string | null },
): { role: PracticeRole; ownerId: string; name: string } | null {
  const scope = scopedOrReject(identity, res, claimed);
  if (!scope) return null;
  return { role: sideOf(scope.role) as PracticeRole, ownerId: scope.ownerId, name: scope.identity.name };
}

const TYPES: QuestionType[] = ['single', 'multiple', 'judge'];
const LEVELS: QuestionDifficulty[] = ['basic', 'medium', 'hard'];

function asQuestionType(value: unknown): QuestionType | null {
  return TYPES.includes(value as QuestionType) ? (value as QuestionType) : null;
}

function parseQuestions(value: unknown): RawQuestionInput[] | null {
  if (!Array.isArray(value) || !value.length) return null;
  const out: RawQuestionInput[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const raw = item as Record<string, unknown>;
    const type = asQuestionType(raw.type);
    if (!type) return null;
    const options = raw.options;
    if (!Array.isArray(options) || !options.length) return null;
    const parsedOptions = options.map((o) => {
      const opt = (o ?? {}) as Record<string, unknown>;
      const reason = asString(opt.reason).trim();
      return { id: asString(opt.id).trim(), text: asString(opt.text).trim(), ...(reason ? { reason } : {}) };
    });
    const difficulty = LEVELS.includes(raw.difficulty as QuestionDifficulty) ? (raw.difficulty as QuestionDifficulty) : undefined;
    out.push({
      type,
      stem: asString(raw.stem),
      options: parsedOptions,
      answer: asStringArray(raw.answer),
      explanation: asString(raw.explanation),
      knowledgePoint: asString(raw.knowledgePoint),
      ...(difficulty ? { difficulty } : {}),
    });
  }
  return out;
}

export function registerPracticeRoutes(
  router: Router,
  service: PracticeService,
  store: PracticeStore,
  workspaceRoot: string,
  audit: AuditStore,
  safety: SafetyStore,
): void {
  const authoring = createPracticeAuthoring(store);

  router.get('/api/v1/practice/sets', ({ res, query, identity }) => {
    const scope = practiceScope(identity, res, { role: query.get('role'), ownerId: query.get('ownerId') });
    if (!scope) return;
    const items = service.sets(scope.ownerId);
    sendJson(res, 200, { items, count: items.length, role: scope.role, ownerId: scope.ownerId, stats: service.stats() });
  });

  router.get('/api/v1/practice/sets/:id', ({ res, params, query, identity }) => {
    const scope = practiceScope(identity, res, { role: query.get('role'), ownerId: query.get('ownerId') });
    if (!scope) return;
    const detail = service.detail(params.id ?? '', scope.ownerId);
    if (!detail) {
      sendJson(res, 404, { error: 'not_found', message: '题目集不存在' });
      return;
    }
    sendJson(res, 200, detail);
  });

  router.get('/api/v1/practice/wrong', ({ res, query, identity }) => {
    const scope = practiceScope(identity, res, { role: query.get('role'), ownerId: query.get('ownerId') });
    if (!scope) return;
    const items = service.wrongs(scope.ownerId, query.get('includeResolved') === 'true');
    sendJson(res, 200, { items, count: items.length, ownerId: scope.ownerId });
  });

  /** 记一条非题库错题（助学 Agent 自测里做错的题）：直接进错题本，不再依赖题库里有这道题 */
  router.post('/api/v1/practice/wrong/custom', async ({ req, res, identity }) => {
    const scope = practiceScope(identity, res, { role: null, ownerId: null });
    if (!scope) return;
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    try {
      const item = service.addCustomWrong(scope.ownerId, {
        stem: asString(body.stem),
        knowledgePoint: asString(body.knowledgePoint),
        answer: asStringArray(body.answer),
        explanation: asString(body.explanation),
      });
      sendJson(res, 201, { item });
    } catch (err) {
      sendJson(res, 400, { error: 'bad_custom_wrong', message: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/v1/practice/variants', ({ res, query }) => {
    const questionId = asString(query.get('questionId') ?? '').trim();
    if (!questionId) {
      sendJson(res, 400, { error: 'question_required', message: '缺少 questionId' });
      return;
    }
    const data = service.variants(questionId);
    if (!data) {
      sendJson(res, 404, { error: 'not_found', message: '题目不存在' });
      return;
    }
    sendJson(res, 200, data);
  });

  router.get('/api/v1/practice/report', ({ res, query, identity }) => {
    const scope = practiceScope(identity, res, { role: query.get('role'), ownerId: query.get('ownerId') });
    if (!scope) return;
    const tutor = readTutorActivity(workspaceRoot, scope.ownerId, 14, service.pointIndex());
    sendJson(res, 200, service.report(scope.ownerId, tutor));
  });

  router.post('/api/v1/practice/attempts', async ({ req, res, identity }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const scope = practiceScope(identity, res, { role: asString(body.role) || null, ownerId: asString(body.ownerId) || null });
    if (!scope) return;
    const ownerId = scope.ownerId;
    const setId = asString(body.setId).trim();
    const rawAnswers = body.answers;
    if (!Array.isArray(rawAnswers) || !rawAnswers.length) {
      sendJson(res, 400, { error: 'empty_answers', message: '至少作答一题才能提交' });
      return;
    }
    const answers = rawAnswers.map((a) => {
      const item = (a ?? {}) as Record<string, unknown>;
      return { questionId: asString(item.questionId).trim(), choice: asStringArray(item.choice).map((c) => c.trim()) };
    });
    const elapsedMs = typeof body.elapsedMs === 'number' && Number.isFinite(body.elapsedMs) ? body.elapsedMs : 0;
    const questionIds = asStringArray(body.questionIds).map((id) => id.trim()).filter(Boolean);
    const outcome = service.grade({
      setId,
      studentId: ownerId,
      answers,
      elapsedMs,
      ...(questionIds.length ? { questionIds } : {}),
    });
    if (!outcome.ok) {
      sendJson(res, outcome.error === 'not_found' ? 404 : 400, { error: outcome.error, message: outcome.message });
      return;
    }
    sendJson(res, 201, { attemptId: outcome.result.attemptId, result: outcome.result, stats: service.stats() });
  });

  router.post('/api/v1/practice/wrong/:questionId/resolve', async ({ req, res, params, identity }) => {
    let body: Record<string, unknown> = {};
    try {
      body = await readBody(req);
    } catch {
      body = {};
    }
    const scope = practiceScope(identity, res, { role: asString(body.role) || null, ownerId: asString(body.ownerId) || null });
    if (!scope) return;
    const resolved = body.resolved !== false;
    const ok = service.resolve(params.questionId ?? '', scope.ownerId, resolved);
    sendJson(res, ok ? 200 : 404, { ok, resolved });
  });

  router.post('/api/v1/practice/sets', async ({ req, res, identity }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const scope = practiceScope(identity, res, { role: asString(body.role) || null, ownerId: asString(body.ownerId) || null });
    if (!scope) return;
    if (scope.role !== 'teacher') {
      sendJson(res, 403, { error: 'forbidden', message: '只有教师能建题目集' });
      return;
    }
    const ownerId = scope.ownerId;
    const questions = parseQuestions(body.questions);
    if (!questions) {
      sendJson(res, 400, { error: 'bad_questions', message: 'questions 必须是非空数组，且每题含 type/stem/options/answer/explanation/knowledgePoint' });
      return;
    }
    // 建集前预审：命中不可放行词条时拒绝入库，并把材料留给人工复核
    const verdict = moderateSet(safety, { ownerId, course: asString(body.course), title: asString(body.title), questions });
    if (verdict.action === 'block') {
      audit.record({
        actor: { id: ownerId, role: 'teacher' },
        action: 'practice.set.create',
        target: asString(body.title),
        outcome: 'denied',
        detail: { error: 'content_blocked', hits: verdict.hits.map((h) => h.word) },
      });
      sendJson(res, 409, {
        error: 'content_blocked',
        message: '题目命中不可放行词条（' + verdict.hits.map((h) => h.word).join('、') + '），已进入人工复核队列；请修改后重新提交',
        reviewId: verdict.item?.id ?? '',
        hits: verdict.hits,
      });
      return;
    }
    const outcome = authoring.createSet({
      ownerId,
      course: asString(body.course),
      title: asString(body.title),
      source: asString(body.source),
      questions,
    });
    if (!outcome.ok) {
      audit.record({
        actor: { id: ownerId, role: 'teacher' },
        action: 'practice.set.create',
        target: asString(body.title),
        outcome: 'denied',
        detail: { error: outcome.error },
      });
      sendJson(res, 400, { error: outcome.error, message: outcome.message });
      return;
    }
    audit.record({
      actor: { id: ownerId, role: 'teacher' },
      action: 'practice.set.create',
      target: outcome.set.id,
      outcome: 'ok',
      detail: { course: outcome.set.course, title: outcome.set.title, questions: questions.length },
    });
    sendJson(res, 201, { set: outcome.set, stats: service.stats() });
  });

  router.post('/api/v1/practice/sets/:id/remove', async ({ req, res, params, identity }) => {
    let body: Record<string, unknown> = {};
    try {
      body = await readBody(req);
    } catch {
      body = {};
    }
    const scope = practiceScope(identity, res, { role: asString(body.role) || null, ownerId: asString(body.ownerId) || null });
    if (!scope) return;
    if (scope.role !== 'teacher') {
      sendJson(res, 403, { error: 'forbidden', message: '只有教师能删除题目集' });
      return;
    }
    const ownerId = scope.ownerId;
    const outcome = authoring.removeSet(params.id ?? '', ownerId);
    audit.record({
      actor: { id: ownerId, role: 'teacher' },
      action: 'practice.set.remove',
      target: params.id ?? '',
      outcome: outcome === 'ok' ? 'ok' : 'denied',
      detail: { reason: outcome },
    });
    const status = outcome === 'ok' ? 200 : outcome === 'not_found' ? 404 : 403;
    sendJson(res, status, {
      removed: outcome === 'ok',
      reason: outcome,
      message: outcome === 'has_attempts' ? '该题目集已有作答记录，不能删除' : undefined,
    });
  });
}