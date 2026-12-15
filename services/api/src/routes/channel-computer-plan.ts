/**
 * 计划级整份授权路由：一次授权整份动作清单，再按序逐步执行。
 * 角色口径与逐次授权一致：读（教师/管理员/审计）与写（教师/管理员）分开。
 */
import type { InputAction } from '../../../../agent-runtime/src/tools/computer/input.ts';
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';
import { authorizePlan, cancelPlan, findPlan, runPlanStep } from '../channels/computer-plan.ts';

const READ_ROLES = ['teacher', 'org_admin', 'auditor'] as const;
const WRITE_ROLES = ['teacher', 'org_admin'] as const;

interface StepInput {
  id?: string;
  title?: string;
  action: InputAction;
  expectTitle?: string;
  expectHwnd?: number;
}

function parseBody(raw: Record<string, unknown>): { goal: string; steps: StepInput[]; expectTitle: string; expectHwnd?: number } | null {
  const goal = asString(raw.goal).trim();
  if (!goal) return null;
  const list = Array.isArray(raw.steps) ? raw.steps : [];
  const steps: StepInput[] = [];
  for (const item of list) {
    if (typeof item !== 'object' || item === null) return null;
    const rec = item as Record<string, unknown>;
    const act = rec.action;
    if (typeof act !== 'object' || act === null) return null;
    const a = act as Record<string, unknown>;
    const kind = asString(a.kind).trim() as InputAction['kind'];
    if (!kind) return null;
    const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    steps.push({
      id: asString(rec.id) || undefined,
      title: asString(rec.title) || undefined,
      action: {
        kind, x: num(a.x), y: num(a.y), amount: num(a.amount),
        text: typeof a.text === 'string' ? a.text : undefined,
        key: typeof a.key === 'string' ? a.key : undefined,
        button: a.button === 'right' ? 'right' : a.button === 'left' ? 'left' : undefined,
      },
      expectTitle: asString(rec.expectTitle) || undefined,
      expectHwnd: num(rec.expectHwnd),
    });
  }
  return {
    goal,
    steps,
    expectTitle: asString(raw.expectTitle).trim(),
    ...(typeof raw.expectHwnd === 'number' && Number.isFinite(raw.expectHwnd) ? { expectHwnd: Number(raw.expectHwnd) } : {}),
  };
}

export function registerChannelComputerPlanRoutes(router: Router, workspaceRoot: string, audit: AuditStore): void {
  router.post('/api/v1/channel/computer/plans', async ({ req, res, identity }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req, 64 * 1024);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_body', message: err instanceof Error ? err.message : '请求体无法解析' });
      return;
    }
    const parsed = parseBody(body);
    if (!parsed) {
      sendJson(res, 400, { error: 'bad_plan', message: '需要 goal 与非空的 steps（每步含 action）' });
      return;
    }
    const result = authorizePlan(workspaceRoot, { ...parsed, actor: identity?.userId ?? 'anonymous' });
    if (!result.ok) {
      audit.record({
        actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'teacher', name: identity?.name ?? '' },
        action: 'channel.computer.plan_authorize', target: parsed.goal, outcome: 'denied',
        detail: { code: result.code, message: result.reason },
      });
      sendJson(res, 400, { error: result.code, message: result.reason });
      return;
    }
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'teacher', name: identity?.name ?? '' },
      action: 'channel.computer.plan_authorize', target: result.grant.id, outcome: 'ok',
      detail: { goal: parsed.goal, steps: result.grant.steps.length, fingerprint: result.grant.fingerprint.slice(0, 16) },
    });
    sendJson(res, 201, {
      grant: result.grant,
      confirmHint: '一次批准覆盖整份 ' + result.grant.steps.length + ' 步清单（60 秒有效）；仍需按序执行，每步核对窗口，任一步失败立即熔断，急停始终有效',
    });
  }, { roles: [...WRITE_ROLES] });

  router.get('/api/v1/channel/computer/plans/:id', async ({ res, params }) => {
    const grant = findPlan(workspaceRoot, asString(params.id).trim());
    if (!grant) {
      sendJson(res, 404, { error: 'not_found', message: '没有这份计划授权' });
      return;
    }
    sendJson(res, 200, { grant });
  }, { roles: [...READ_ROLES] });

  router.post('/api/v1/channel/computer/plans/:id/steps/:stepId/run', async ({ req, res, params, identity }) => {
    let body: Record<string, unknown> = {};
    try {
      body = await readBody(req, 16 * 1024);
    } catch {
      sendJson(res, 400, { error: 'bad_body', message: '请求体无法解析' });
      return;
    }
    const out = await runPlanStep(workspaceRoot, asString(params.id).trim(), {
      fingerprint: asString(body.fingerprint).trim(),
      stepId: asString(params.stepId).trim(),
    });
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'teacher', name: identity?.name ?? '' },
      action: 'channel.computer.plan_run', target: asString(params.id) + '/' + asString(params.stepId),
      outcome: out.ok ? 'ok' : 'denied',
      detail: { code: out.code, message: out.message, status: out.grant?.status ?? 'not_found' },
    });
    sendJson(res, out.ok ? 200 : out.code === 'not_found' ? 404 : out.code === 'agent_unreachable' ? 502 : 409, out);
  }, { roles: [...WRITE_ROLES] });

  router.post('/api/v1/channel/computer/plans/:id/cancel', async ({ res, params, identity }) => {
    const out = cancelPlan(workspaceRoot, asString(params.id).trim());
    if (!out) {
      sendJson(res, 404, { error: 'not_found', message: '没有这份计划授权' });
      return;
    }
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'teacher', name: identity?.name ?? '' },
      action: 'channel.computer.plan_cancel', target: asString(params.id), outcome: out.ok ? 'ok' : 'denied',
      detail: { code: out.code, message: out.message },
    });
    sendJson(res, out.ok ? 200 : 409, out);
  }, { roles: [...WRITE_ROLES] });
}
