/**
 * 计划级整份授权（M36）：一次批准覆盖整份动作清单，但仍保留逐步核验。
 *
 * 与「逐次授权」的区别：逐次授权每一步都要人工点一次；整份授权只在开头点一次，
 * 之后按清单顺序自动执行。为了不让「一次点头」变成「无限授权」，这里锁死五件事：
 *  1. 清单一旦批准即生成指纹，动作、顺序、目标窗口任一项变化都不认；
 *  2. 最多 20 步（与本地代理的连续操作上限一致）；
 *  3. 授权 60 秒过期，超时后未执行步骤全部作废；
 *  4. 每一步执行前重新核对前台窗口（标题 + 可选 HWND），不符立即熔断；
 *  5. 每步仍消耗本地代理的一次性 nonce，急停开关始终有效。
 */
import { createHash } from 'node:crypto';
import { validateInput, type InputAction } from './input.ts';

export const PLAN_TTL_MS = 60_000;
export const PLAN_MAX_STEPS = 20;

export interface PlanGrantStep {
  id: string;
  title: string;
  action: InputAction;
  expectTitle: string;
  /** 窗口句柄（可选）：锁死到具体窗口实例，标题相同但句柄不同也要拒绝 */
  expectHwnd?: number;
  fingerprint: string;
}

export interface PlanGrant {
  id: string;
  actor: string;
  goal: string;
  steps: PlanGrantStep[];
  /** 整份计划的指纹：授权卡片展示前 16 位，执行时必须原样带回 */
  fingerprint: string;
  createdAt: number;
  expiresAt: number;
  status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled' | 'expired';
  /** 已执行成功的步骤 id，重放会被拒绝 */
  usedStepIds: string[];
  cursor: number;
  reason: string;
}

export type GrantInput = {
  actor: string;
  goal: string;
  steps: Array<{ id?: string; title?: string; action: InputAction; expectTitle?: string; expectHwnd?: number }>;
  expectTitle?: string;
  expectHwnd?: number;
  now?: number;
  ttlMs?: number;
};

export type GrantResult = { ok: true; grant: PlanGrant } | { ok: false; code: string; reason: string };

/** 单步指纹：动作本身 + 目标窗口，改一个坐标就不认 */
export function stepFingerprint(step: { action: InputAction; expectTitle: string; expectHwnd?: number }): string {
  const canonical = JSON.stringify({
    action: {
      amount: step.action.amount ?? null, button: step.action.button ?? null, key: step.action.key ?? null,
      kind: step.action.kind, text: step.action.text ?? null, x: step.action.x ?? null, y: step.action.y ?? null,
    },
    expectTitle: step.expectTitle.trim(),
    expectHwnd: step.expectHwnd ?? null,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

/** 整份计划指纹：把步骤 id、顺序与单步指纹串起来，插入/调换/篡改任一步都会变 */
export function planFingerprint(grantId: string, steps: PlanGrantStep[]): string {
  const canonical = JSON.stringify({
    id: grantId,
    steps: steps.map((s) => ({ id: s.id, title: s.title, fingerprint: s.fingerprint })),
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export function createPlanGrant(input: GrantInput): GrantResult {
  const goal = String(input.goal ?? '').trim();
  if (!goal) return { ok: false, code: 'goal_required', reason: '缺少操作目标 goal' };
  const raw = Array.isArray(input.steps) ? input.steps : [];
  if (!raw.length) return { ok: false, code: 'no_steps', reason: '整份授权需要至少一步动作' };
  if (raw.length > PLAN_MAX_STEPS) {
    return { ok: false, code: 'too_many_steps', reason: '一次整份授权最多 ' + PLAN_MAX_STEPS + ' 步，请拆分计划' };
  }
  const now = input.now ?? Date.now();
  const ttl = input.ttlMs ?? PLAN_TTL_MS;
  const grantId = 'pg-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  const steps: PlanGrantStep[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i]!;
    const checked = validateInput(item.action);
    if (!checked.ok) return { ok: false, code: checked.code, reason: '第 ' + (i + 1) + ' 步不合法：' + checked.reason };
    const expectTitle = String(item.expectTitle ?? input.expectTitle ?? '').trim();
    const expectHwnd = item.expectHwnd ?? input.expectHwnd;
    if (expectHwnd !== undefined && (!Number.isInteger(expectHwnd) || expectHwnd <= 0)) {
      return { ok: false, code: 'bad_hwnd', reason: '第 ' + (i + 1) + ' 步的窗口句柄不是正整数' };
    }
    const step: PlanGrantStep = {
      id: String(item.id ?? 's' + (i + 1)),
      title: String(item.title ?? '步骤 ' + (i + 1)).slice(0, 80),
      action: item.action,
      expectTitle,
      ...(expectHwnd !== undefined ? { expectHwnd } : {}),
      fingerprint: '',
    };
    step.fingerprint = stepFingerprint(step);
    steps.push(step);
  }
  const grant: PlanGrant = {
    id: grantId,
    actor: input.actor,
    goal,
    steps,
    fingerprint: planFingerprint(grantId, steps),
    createdAt: now,
    expiresAt: now + ttl,
    status: 'pending',
    usedStepIds: [],
    cursor: 0,
    reason: '',
  };
  return { ok: true, grant };
}

/** 执行门禁：状态、指纹、过期、顺序、重放一次判完，任一不满足就不下发动作 */
export function gatePlanStep(
  grant: PlanGrant,
  input: { fingerprint: string; stepId: string; now?: number },
): { ok: true; step: PlanGrantStep } | { ok: false; code: string; reason: string } {
  const now = input.now ?? Date.now();
  if (!input.fingerprint || input.fingerprint !== grant.fingerprint) {
    return { ok: false, code: 'fingerprint_mismatch', reason: '整份计划指纹不符：动作或顺序与授权时不一致' };
  }
  if (grant.status === 'cancelled') return { ok: false, code: 'cancelled', reason: '该计划已被人工取消' };
  if (grant.status === 'failed') return { ok: false, code: 'plan_failed', reason: '该计划已有步骤失败，后续步骤已熔断' };
  if (grant.status === 'done') return { ok: false, code: 'plan_done', reason: '该计划已执行完毕，请重新授权' };
  if (grant.expiresAt <= now || grant.status === 'expired') {
    return { ok: false, code: 'expired', reason: '整份授权已过期（有效期 60 秒），请重新确认' };
  }
  const step = grant.steps.find((s) => s.id === input.stepId);
  if (!step) return { ok: false, code: 'unknown_step', reason: '计划里没有这一步：' + input.stepId };
  if (grant.usedStepIds.includes(step.id)) return { ok: false, code: 'already_used', reason: '该步骤已执行过，不允许重放' };
  const index = grant.steps.indexOf(step);
  if (index !== grant.cursor) {
    return { ok: false, code: 'out_of_order', reason: '必须按顺序执行：当前应为 ' + (grant.steps[grant.cursor]?.id ?? '（已完成）') + '，不是 ' + step.id };
  }
  return { ok: true, step };
}

/** 成功一步推进游标；失败一步把整份计划熔断为 failed，后续不再执行 */
export function settlePlanStep(grant: PlanGrant, stepId: string, ok: boolean, reason: string): void {
  if (ok) {
    grant.usedStepIds.push(stepId);
    grant.cursor += 1;
    grant.status = grant.cursor >= grant.steps.length ? 'done' : 'running';
    grant.reason = grant.status === 'done' ? '整份计划已执行完毕' : '';
    return;
  }
  grant.status = 'failed';
  grant.reason = '第 ' + stepId + ' 步失败：' + reason + '；后续步骤已熔断';
}
