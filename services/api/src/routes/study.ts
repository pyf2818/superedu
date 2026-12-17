/**
 * 助学 Agent 的后端支撑（学生端）：
 *  - GET  /api/v1/study/context：当前可学的课程、未解决错题数、薄弱知识点、可检索库数；
 *    全部来自真实记录，没有数据就返回 0 或空数组，不造样例。
 *  - POST /api/v1/study/keep：把助学 Agent 产出的文件存进学生自己的「我的资料」（library/uploads）。
 */
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { scopedOrReject } from '../http/identity.ts';
import type { Identity } from '../auth/service.ts';
import type { PracticeService } from '../practice/service.ts';
import type { AuditStore } from '../audit/store.ts';
import type { CurriculumState } from '../curriculum/store.ts';
import { absOf, idOf, uniqueName } from '../library/items.ts';
import { mutateIndex } from '../library/store.ts';

export interface StudyDeps {
  practice: PracticeService;
  kb: { visibleBases(role: string, ownerId: string): Array<{ id: string }> };
  curriculum: { snapshot(): CurriculumState };
  /** Agent 产物所在的根（artifacts 目录在其下） */
  artifactRoot: (identity: Identity | null) => string;
  /** 学生自己的资料库根（uploads 目录在其下） */
  libraryRoot: (identity: Identity | null) => string;
  audit: AuditStore;
}

export function registerStudyRoutes(router: Router, deps: StudyDeps): void {
  router.get('/api/v1/study/context', ({ res, identity }) => {
    const scope = scopedOrReject(identity, res, { role: null, ownerId: null });
    if (!scope) return;
    const ownerId = scope.ownerId;
    const state = deps.curriculum.snapshot();
    const courses = state.courses.map((c) => ({
      id: c.id, name: c.name, teacherName: c.teacherName, semester: c.semester,
    }));
    let wrongCount = 0;
    const weakCount = new Map<string, number>();
    try {
      const wrongs = deps.practice.wrongs(ownerId, false);
      wrongCount = wrongs.length;
      for (const w of wrongs) {
        const point = (w.knowledgePoint ?? '').trim();
        if (point) weakCount.set(point, (weakCount.get(point) ?? 0) + 1);
      }
    } catch { /* 错题本读不到就按 0 返回，不阻断上下文接口 */ }
    const weakPoints = [...weakCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([point, count]) => ({ point, count }));
    let kbBases = 0;
    try {
      kbBases = deps.kb.visibleBases(identity?.role as never, ownerId).length;
    } catch { /* 库读不到按 0 */ }
    sendJson(res, 200, {
      courses: courses.slice(0, 6),
      wrongCount,
      weakPoints,
      kbBases,
      generatedAt: Date.now(),
    });
  });

  router.post('/api/v1/study/keep', async ({ req, res, identity }) => {
    const scope = scopedOrReject(identity, res, { role: null, ownerId: null });
    if (!scope) return;
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const raw = asString(body.fileName).trim();
    const fileName = basename(raw);
    if (!fileName || raw !== fileName || /[\\/]/.test(raw)) {
      sendJson(res, 400, { error: 'bad_name', message: '文件名不合法' });
      return;
    }
    const src = join(deps.artifactRoot(identity), 'artifacts', fileName);
    try {
      if (!statSync(src).isFile()) throw new Error('not a file');
    } catch {
      sendJson(res, 404, { error: 'not_found', message: '产物不存在或已被清理：' + fileName });
      return;
    }
    const root = deps.libraryRoot(identity);
    const finalName = uniqueName(root, 'uploads', fileName);
    try {
      mkdirSync(join(root, 'uploads'), { recursive: true });
      copyFileSync(src, absOf(root, 'uploads', finalName));
    } catch (err) {
      console.error('[study] keep failed', err);
      sendJson(res, 500, { error: 'keep_failed', message: '存入我的资料失败，请稍后重试' });
      return;
    }
    const at = Date.now();
    mutateIndex(root, (index) => {
      const key = idOf('uploads', finalName);
      index.items[key] = { ...(index.items[key] ?? {}), ownerId: scope.ownerId, ownerName: scope.identity.name ?? '', createdAt: at, openedAt: at };
    });
    deps.audit.record({ actor: { id: scope.ownerId, name: scope.identity.name ?? '', role: scope.role ?? 'student' }, action: 'study.keep', target: finalName, outcome: 'ok' });
    sendJson(res, 201, { ok: true, name: finalName, id: idOf('uploads', finalName) });
  });
}