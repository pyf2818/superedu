/** 专业—课程—课时路由：教师端管理，学生端仅看已发布课时 */
import type { Router } from '../http/router.ts';
import { asString, asStringArray, readBody, sendJson } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';
import type { CurriculumStore } from '../curriculum/store.ts';

const TEACHER_ROLES = ['teacher', 'org_admin'] as const;

export function registerCurriculumRoutes(router: Router, store: CurriculumStore, audit: AuditStore): void {
  router.get('/api/v1/curriculum', ({ res, identity }) => {
    const data = store.snapshot();
    if (identity?.role === 'student') {
      sendJson(res, 200, {
        majors: data.majors,
        courses: data.courses,
        units: data.units.filter((u) => u.publishedToStudents),
      });
      return;
    }
    sendJson(res, 200, data);
  });

  router.post('/api/v1/curriculum/majors', async ({ req, res, identity }) => {
    const body = await readBody(req).catch(() => null);
    if (!body) { sendJson(res, 400, { error: 'bad_request' }); return; }
    const name = asString(body.name).trim();
    if (!name) { sendJson(res, 400, { error: 'name_required', message: '专业名称不能为空' }); return; }
    const item = store.addMajor({
      name,
      department: asString(body.department, '公共教学部').trim(),
      certificates: asStringArray(body.certificates),
      competitions: asStringArray(body.competitions),
    });
    audit.record({ actor: { id: identity?.userId ?? 't', role: identity?.role ?? 'teacher', name: identity?.name ?? '' }, action: 'curriculum.major.create', target: item.id, outcome: 'ok' });
    sendJson(res, 201, { item });
  }, { roles: [...TEACHER_ROLES] });

  router.post('/api/v1/curriculum/courses', async ({ req, res, identity }) => {
    const body = await readBody(req).catch(() => null);
    if (!body) { sendJson(res, 400, { error: 'bad_request' }); return; }
    const name = asString(body.name).trim();
    const majorId = asString(body.majorId).trim();
    if (!name || !majorId) { sendJson(res, 400, { error: 'fields_required', message: '课程名与所属专业必填' }); return; }
    const item = store.addCourse({
      majorId,
      name,
      teacherId: identity?.userId ?? 'u-teacher-001',
      teacherName: identity?.name ?? '教师',
      semester: asString(body.semester, '2026-2027-1'),
      kbBaseIds: asStringArray(body.kbBaseIds),
    });
    sendJson(res, 201, { item });
  }, { roles: [...TEACHER_ROLES] });

  router.post('/api/v1/curriculum/units', async ({ req, res }) => {
    const body = await readBody(req).catch(() => null);
    if (!body) { sendJson(res, 400, { error: 'bad_request' }); return; }
    const title = asString(body.title).trim();
    const courseId = asString(body.courseId).trim();
    if (!title || !courseId) { sendJson(res, 400, { error: 'fields_required', message: '课时标题与所属课程必填' }); return; }
    const item = store.addUnit({
      courseId,
      title,
      hours: typeof body.hours === 'number' && body.hours > 0 ? body.hours : 2,
      objectives: asStringArray(body.objectives),
      artifactIds: [],
      publishedToStudents: body.publishedToStudents === true,
    });
    sendJson(res, 201, { item });
  }, { roles: [...TEACHER_ROLES] });

  router.patch('/api/v1/curriculum/units/:id/publish', async ({ req, res, params }) => {
    const body = await readBody(req).catch(() => null);
    if (!body) { sendJson(res, 400, { error: 'bad_request' }); return; }
    const updated = store.setUnitPublished(asString(params.id), body.published === true);
    if (!updated) { sendJson(res, 404, { error: 'not_found', message: '课时不存在' }); return; }
    sendJson(res, 200, { item: updated });
  }, { roles: [...TEACHER_ROLES] });
}
