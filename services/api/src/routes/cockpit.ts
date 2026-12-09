/** 驾驶舱路由（M7）：演示清单 → 人工确认 → 执行决定；通道未接入时只留痕、如实报告 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { ServerResponse } from 'node:http';
import type { Platform, SandboxMode, UserRole } from '../../../../packages/sdk/src/index.ts';
import type { Runtime, TaskInput } from '../../../../agent-runtime/src/index.ts';
import { computerWhitelist } from '../../../../agent-runtime/src/index.ts';
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';

/** 驾驶舱面向教师/管理/审计；学生端不提供桌面操控能力，一律 403。
 * 角色来自会话，请求里带的 role/userId/userName 一律不作为身份依据 */
function sessionRole(identity: { role: UserRole; userId: string; name: string } | null): UserRole {
  return identity?.role ?? 'student';
}

function denyIfStudent(res: ServerResponse, role: UserRole): boolean {
  if (role !== 'student') return false;
  sendJson(res, 403, { error: 'forbidden', message: '电脑控制仅对教师/管理/审计角色开放' });
  return true;
}

/** 读类接口的策略声明：把「学生 403」下沉到路由层统一判定，避免每个 handler 各自记得检查 */
const COCKPIT_READ: { roles: UserRole[] } = { roles: ['teacher', 'org_admin', 'auditor'] };

interface PlanSummary { file: string; goal: string; steps: number; approvals: number; at: number }

/** 计划文件解析容错：坏文件跳过，不让一个坏 JSON 拖垮整页清单 */
function listPlans(workspaceRoot: string): PlanSummary[] {
  const dir = join(workspaceRoot, '.cockpit');
  if (!existsSync(dir)) return [];
  const out: PlanSummary[] = [];
  for (const file of readdirSync(dir).filter((f) => /^plan-.*\.json$/.test(f))) {
    try {
      const plan = JSON.parse(readFileSync(join(dir, file), 'utf8')) as { goal?: string; steps?: unknown[]; approvals?: number };
      out.push({
        file,
        goal: plan.goal ?? '未记录目标',
        steps: Array.isArray(plan.steps) ? plan.steps.length : 0,
        approvals: typeof plan.approvals === 'number' ? plan.approvals : 0,
        at: statSync(join(dir, file)).mtimeMs,
      });
    } catch {
      continue;
    }
  }
  return out.sort((a, b) => b.at - a.at).slice(0, 30);
}

function readPlan(workspaceRoot: string, file: string): Record<string, unknown> | null {
  const safe = file.replace(/[^\w.-]/g, '');
  const abs = join(workspaceRoot, '.cockpit', safe);
  if (!safe || !existsSync(abs)) return null;
  try {
    return JSON.parse(readFileSync(abs, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function registerCockpitRoutes(router: Router, runtime: Runtime, audit: AuditStore, workspaceRoot: string): void {
  /** 白名单、禁止项与通道状态：前端据此解释「能做什么」与「为什么现在做不了」 */
  router.get('/api/v1/cockpit/config', ({ res }) => {
    const list = computerWhitelist();
    sendJson(res, 200, {
      ...list,
      channel: 'not_connected',
      levels: [
        { level: 'L0', label: '只读观察', confirm: false },
        { level: 'L1', label: '工作区内生成计划', confirm: false },
        { level: 'L2', label: '本机输入/启动白名单应用', confirm: false },
        { level: 'L3', label: '操控真实桌面、对外提交', confirm: true },
        { level: 'L4', label: '破坏性动作', confirm: false },
      ],
      note: '真实桌面通道未接入：当前只提供演示清单与留痕，不会对电脑做任何实际操作',
    });
  }, COCKPIT_READ);

  router.get('/api/v1/cockpit/plans', ({ res }) => {
    const items = listPlans(workspaceRoot);
    sendJson(res, 200, { items, count: items.length });
  }, COCKPIT_READ);

  router.get('/api/v1/cockpit/plans/:file', ({ res, params }) => {
    const plan = readPlan(workspaceRoot, params.file ?? '');
    if (!plan) { sendJson(res, 404, { error: 'not_found', message: '计划不存在或已损坏' }); return; }
    sendJson(res, 200, plan);
  }, COCKPIT_READ);

  /** 发起一次驾驶舱会话：写入内核任务队列，由内核生成演示清单（platform=office） */
  router.post('/api/v1/cockpit/sessions', async ({ req, res, identity }) => {
    let reqBody: Record<string, unknown>;
    try {
      reqBody = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const goal = asString(reqBody.goal).trim();
    const role = sessionRole(identity);
    if (denyIfStudent(res, role)) return;
    if (!goal) { sendJson(res, 400, { error: 'goal_required', message: '缺少操作目标 goal' }); return; }
    const platform: Platform = 'office';
    const sandbox: SandboxMode = 'workspace-write';
    const input: TaskInput = {
      platform,
      intent: 'office-computer',
      prompt: '请用 computer.plan 生成演示清单，目标：' + goal,
      kbBaseIds: [],
      sandbox,
      user: {
        id: identity?.userId ?? 'anonymous',
        name: identity?.name ?? '',
        role,
        orgName: identity?.orgName ?? '',
      },
    };
    const { taskId } = runtime.submit(input);
    audit.record({
      actor: { id: input.user.id, role, name: input.user.name },
      action: 'cockpit.session',
      target: taskId,
      outcome: 'ok',
      detail: { goal, platform },
    });
    sendJson(res, 202, {
      taskId,
      goal,
      platform,
      stream: '/api/v1/tasks/' + taskId + '/stream',
      channel: 'not_connected',
    });
  });

  /** 登记执行决定：批准只代表「允许执行」，不代表已执行；通道未接入时如实返回 */
  router.post('/api/v1/cockpit/decisions', async ({ req, res, identity }) => {
    let reqBody: Record<string, unknown> = {};
    try {
      reqBody = await readBody(req);
    } catch {
      reqBody = {};
    }
    const planFile = asString(reqBody.planFile);
    const decision = asString(reqBody.decision, 'reject');
    const role = sessionRole(identity);
    if (denyIfStudent(res, role)) return;
    if (decision !== 'approve' && decision !== 'reject') {
      sendJson(res, 400, { error: 'bad_decision', message: 'decision 只能是 approve 或 reject' });
      return;
    }
    const plan = planFile ? readPlan(workspaceRoot, planFile) : null;
    if (!plan) { sendJson(res, 404, { error: 'plan_not_found', message: '计划不存在，无法登记决定' }); return; }
    const steps = Array.isArray(plan.steps) ? plan.steps.length : 0;
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role, name: identity?.name ?? '' },
      action: 'cockpit.decision',
      target: planFile,
      outcome: decision === 'approve' ? 'ok' : 'denied',
      detail: { decision, steps },
    });
    sendJson(res, 200, {
      recorded: true,
      decision,
      planFile,
      steps,
      executed: false,
      channel: 'not_connected',
      message: decision === 'approve'
        ? '已登记执行决定。真实桌面通道未接入，本次未对电脑做任何操作；请在设置中心完成本地代理授权后再执行'
        : '已登记拒绝决定，未做任何操作',
    });
  });
}
