/**
 * 定时任务路由：列表 / 创建 / 更新 / 启停 / 删除 / 立即运行 / 执行历史。
 * 归属：只认索引里登记的本人任务；改别人的任务一律 403，不存在的一律 404。
 * 触发：统一走 runner（与手动提交同一链路，审批门不可绕过）。
 */
import type { Router } from '../http/router.ts';
import type { Identity } from '../auth/service.ts';
import { readBody, sendJson } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';
import type { WorkspacePicker } from './library.ts';
import type { ScheduleIndex, ScheduleStore } from '../schedule/store.ts';
import type { ScheduleRunner } from '../schedule/runner.ts';
import type { ScheduleJob, ScheduleOwner } from '../schedule/types.ts';
import { validateFields } from '../schedule/validate.ts';
import { nextRunAt } from '../schedule/next-run.ts';

const MAX_BODY = 64 * 1024;
const ID_RE = /^sch-[a-z0-9-]+$/;
const ROLES = ['teacher', 'org_admin'] as const;

function actorOf(identity: Identity | null): { id: string; name: string; role: string } {
  return {
    id: identity?.userId ?? 'anonymous',
    name: identity?.name ?? '',
    role: identity?.role ?? 'anonymous'
  };
}

function ownerOf(identity: Identity | null): ScheduleOwner {
  return {
    id: identity?.userId ?? '',
    name: identity?.name ?? '',
    role: (identity?.role === 'org_admin' ? 'org_admin' : 'teacher'),
    orgName: identity?.orgName ?? ''
  };
}

/** 列表里给每条任务补一个「下次触发时间」，界面直接展示，不用再算 */
function withNext(job: ScheduleJob): ScheduleJob & { nextAt?: string } {
  if (!job.enabled) return job;
  const next = nextRunAt(job, new Date());
  return next ? { ...job, nextAt: next.toISOString() } : job;
}

export function registerScheduleRoutes(
  router: Router,
  rootFor: WorkspacePicker,
  store: ScheduleStore,
  index: ScheduleIndex,
  runner: ScheduleRunner,
  audit: AuditStore
): void {
  const guard = (identity: Identity | null, res: Parameters<typeof sendJson>[0]): boolean => {
    if (identity?.readOnly) {
      sendJson(res, 403, { error: 'read_only', message: '当前账号是只读账号，不能改动定时任务' });
      return false;
    }
    return true;
  };

  /** 归属闸：非法 id 400、索引里没有 404、不是本人 403、本人根里仍找不到 404 */
  const ownGuard = (
    identity: Identity | null,
    res: Parameters<typeof sendJson>[0],
    id: string
  ): { root: string; job: ScheduleJob } | null => {
    if (!ID_RE.test(id)) {
      sendJson(res, 400, { error: 'bad_id', message: '定时任务 id 格式不合法：' + id });
      return null;
    }
    const entry = index.get(id);
    if (!entry) {
      sendJson(res, 404, { error: 'not_found', message: '没有这个定时任务' });
      return null;
    }
    if (entry.ownerId !== (identity?.userId ?? '')) {
      audit.record({ actor: actorOf(identity), action: 'schedule.access', target: id, outcome: 'denied' });
      sendJson(res, 403, { error: 'not_owner', message: '只能操作自己创建的定时任务' });
      return null;
    }
    const root = rootFor(identity);
    const job = store.find(root, id);
    if (!job) {
      sendJson(res, 404, { error: 'not_found', message: '没有这个定时任务' });
      return null;
    }
    return { root, job };
  };

  const bodyOf = async (req: Parameters<typeof readBody>[0]): Promise<Record<string, unknown> | null> => {
    try {
      return await readBody(req, MAX_BODY);
    } catch {
      return null;
    }
  };

  router.get('/api/v1/schedule', ({ res, identity }) => {
    const items = store.list(rootFor(identity)).map(withNext);
    sendJson(res, 200, { items });
  }, { roles: [...ROLES] });

  router.post('/api/v1/schedule', async ({ req, res, identity }) => {
    if (!guard(identity, res)) return;
    const body = await bodyOf(req);
    if (!body) {
      sendJson(res, 400, { error: 'bad_body', message: '请求体无法解析' });
      return;
    }
    const checked = validateFields(body);
    if (!checked.ok) {
      sendJson(res, 400, { error: 'bad_fields', message: checked.message });
      return;
    }
    const root = rootFor(identity);
    const job = store.create(root, checked.value, ownerOf(identity));
    index.put(job.id, { root, ownerId: job.ownerId });
    audit.record({ actor: actorOf(identity), action: 'schedule.create', target: job.id, outcome: 'ok', detail: { name: job.name, kind: job.kind } });
    sendJson(res, 201, { item: withNext(job) });
  }, { roles: [...ROLES] });

  router.patch('/api/v1/schedule/:id', async ({ req, res, params, identity }) => {
    if (!guard(identity, res)) return;
    const owned = ownGuard(identity, res, params.id ?? '');
    if (!owned) return;
    const body = await bodyOf(req);
    if (!body) {
      sendJson(res, 400, { error: 'bad_body', message: '请求体无法解析' });
      return;
    }
    const checked = validateFields(body);
    if (!checked.ok) {
      sendJson(res, 400, { error: 'bad_fields', message: checked.message });
      return;
    }
    const job = store.update(owned.root, owned.job.id, checked.value);
    if (!job) {
      sendJson(res, 404, { error: 'not_found', message: '没有这个定时任务' });
      return;
    }
    audit.record({ actor: actorOf(identity), action: 'schedule.update', target: job.id, outcome: 'ok', detail: { name: job.name, kind: job.kind } });
    sendJson(res, 200, { item: withNext(job) });
  }, { roles: [...ROLES] });

  router.post('/api/v1/schedule/:id/enabled', async ({ req, res, params, identity }) => {
    if (!guard(identity, res)) return;
    const owned = ownGuard(identity, res, params.id ?? '');
    if (!owned) return;
    const body = await bodyOf(req);
    if (!body || typeof body.enabled !== 'boolean') {
      sendJson(res, 400, { error: 'bad_body', message: '需要 enabled 字段（true 或 false）' });
      return;
    }
    const enabled = body.enabled;
    if (enabled && owned.job.kind === 'once') {
      const at = Date.parse(owned.job.scheduledAt ?? '');
      if (Number.isNaN(at) || at <= Date.now()) {
        sendJson(res, 400, { error: 'time_passed', message: '执行时间已过，请先编辑计划时间再启用' });
        return;
      }
    }
    const job = store.setEnabled(owned.root, owned.job.id, enabled);
    if (!job) {
      sendJson(res, 404, { error: 'not_found', message: '没有这个定时任务' });
      return;
    }
    audit.record({ actor: actorOf(identity), action: enabled ? 'schedule.resume' : 'schedule.pause', target: job.id, outcome: 'ok' });
    sendJson(res, 200, { item: withNext(job) });
  }, { roles: [...ROLES] });

  router.del('/api/v1/schedule/:id', ({ res, params, identity }) => {
    if (!guard(identity, res)) return;
    const owned = ownGuard(identity, res, params.id ?? '');
    if (!owned) return;
    const removed = store.remove(owned.root, owned.job.id);
    if (!removed) {
      sendJson(res, 404, { error: 'not_found', message: '没有这个定时任务' });
      return;
    }
    index.remove(owned.job.id);
    audit.record({ actor: actorOf(identity), action: 'schedule.delete', target: owned.job.id, outcome: 'ok', detail: { name: owned.job.name } });
    sendJson(res, 200, { ok: true, id: owned.job.id });
  }, { roles: [...ROLES] });

  router.post('/api/v1/schedule/:id/run', ({ res, params, identity }) => {
    if (!guard(identity, res)) return;
    const owned = ownGuard(identity, res, params.id ?? '');
    if (!owned) return;
    const result = runner.runNow(owned.job, owned.root);
    if (!result.ok) {
      audit.record({ actor: actorOf(identity), action: 'schedule.run', target: owned.job.id, outcome: 'error', detail: { error: result.error } });
      sendJson(res, 409, { error: 'run_failed', message: result.error });
      return;
    }
    audit.record({ actor: actorOf(identity), action: 'schedule.run', target: owned.job.id, outcome: 'ok', detail: { taskId: result.taskId } });
    sendJson(res, 202, { ok: true, taskId: result.taskId });
  }, { roles: [...ROLES] });

  router.get('/api/v1/schedule/:id/history', ({ res, params, identity }) => {
    const owned = ownGuard(identity, res, params.id ?? '');
    if (!owned) return;
    const history = owned.job.history.slice().reverse();
    sendJson(res, 200, { items: history, id: owned.job.id });
  }, { roles: [...ROLES] });
}
