/**
 * 计划级授权的编排层（服务端）：授权落盘 → 按序逐步下发 → 任一步失败熔断。
 *
 * 服务端只持授权与审计，不执行键鼠；执行永远在教师机本地代理，且每步仍带一次性 nonce。
 * 这样「一次点头」只放开这一份清单，不改清单、不换窗口、不延长时间就能继续动作。
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createPlanGrant, gatePlanStep, settlePlanStep, type GrantInput, type PlanGrant,
} from '../../../../agent-runtime/src/tools/computer/plan-grant.ts';
import { agentEnv, callAgent, type AgentEnv } from './computer.ts';

export interface PlanStore { plans: PlanGrant[] }

const MAX_KEEP = 30;

function dirOf(root: string): string {
  return join(root, '.channel', 'computer');
}

function pathOf(root: string): string {
  return join(dirOf(root), 'plans.json');
}

export function loadPlans(root: string): PlanStore {
  const abs = pathOf(root);
  if (!existsSync(abs)) return { plans: [] };
  try {
    const parsed = JSON.parse(readFileSync(abs, 'utf8')) as Partial<PlanStore>;
    return { plans: Array.isArray(parsed.plans) ? parsed.plans : [] };
  } catch {
    return { plans: [] };
  }
}

export function savePlans(root: string, store: PlanStore): void {
  mkdirSync(dirOf(root), { recursive: true });
  const plans = store.plans.slice(-MAX_KEEP).map((p) => ({
    ...p,
    steps: p.steps.map((s) => ({ ...s, action: { ...s.action } })),
  }));
  writeFileSync(pathOf(root), JSON.stringify({ plans }, null, 2), 'utf8');
}

export function findPlan(root: string, id: string): PlanGrant | undefined {
  return loadPlans(root).plans.find((p) => p.id === id);
}

/** 一次批准整份清单：只登记，不执行；返回指纹供界面展示与确认 */
export function authorizePlan(
  root: string,
  input: Omit<GrantInput, 'actor'> & { actor: string },
): { ok: true; grant: PlanGrant } | { ok: false; code: string; reason: string } {
  const made = createPlanGrant(input);
  if (!made.ok) return made;
  const store = loadPlans(root);
  store.plans.push(made.grant);
  savePlans(root, store);
  return made;
}

export interface PlanRunResult {
  ok: boolean;
  code: string;
  message: string;
  grant: PlanGrant;
  agent?: Record<string, unknown>;
}

/** 执行一步：门禁过了才下发；失败即把整份计划熔断，绝不跳到下一步 */
export async function runPlanStep(
  root: string,
  planId: string,
  input: { fingerprint: string; stepId: string; env?: Record<string, string | undefined> },
): Promise<PlanRunResult> {
  const store = loadPlans(root);
  const grant = store.plans.find((p) => p.id === planId);
  if (!grant) return { ok: false, code: 'not_found', message: '没有这份计划授权：' + planId, grant: null as unknown as PlanGrant };
  const gated = gatePlanStep(grant, input);
  if (!gated.ok) {
    return { ok: false, code: gated.code, message: gated.reason, grant };
  }
  const step = gated.step;
  const config: AgentEnv = agentEnv(input.env);
  if (!config.token) {
    settlePlanStep(grant, step.id, false, '后端未配置 SUPEREDU_LOCAL_AGENT_TOKEN');
    savePlans(root, store);
    return { ok: false, code: 'agent_not_configured', message: '后端未配置本机代理 token，整份计划已熔断', grant };
  }
  let res;
  try {
    res = await callAgent(config, '/act', {
      actionId: grant.id + ':' + step.id,
      nonce: randomBytes(16).toString('hex'),
      expiresAt: Date.now() + 30_000,
      expectTitle: step.expectTitle,
      ...(step.expectHwnd !== undefined ? { expectHwnd: step.expectHwnd } : {}),
      action: step.action,
    }, 30_000);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    settlePlanStep(grant, step.id, false, '本机代理不可达：' + message);
    savePlans(root, store);
    return { ok: false, code: 'agent_unreachable', message: '本机代理不可达，整份计划已熔断：' + message, grant };
  }
  const ok = res.status === 200 && res.json.ok === true;
  settlePlanStep(grant, step.id, ok, ok ? '' : String(res.json.message ?? res.json.error ?? '代理拒绝执行'));
  savePlans(root, store);
  return {
    ok,
    code: ok ? 'ok' : String(res.json.error ?? 'agent_error'),
    message: ok
      ? (grant.status === 'done' ? '整份计划已全部执行完成' : '第 ' + step.id + ' 步已执行，后续步骤仍在本份授权内')
      : String(res.json.message ?? res.json.error ?? '代理拒绝执行') + '；整份计划已熔断',
    grant,
    agent: res.json,
  };
}

/** 人工取消：未执行的步骤全部作废，已执行的留痕不动 */
export function cancelPlan(root: string, planId: string, reason = '人工取消'): PlanRunResult | undefined {
  const store = loadPlans(root);
  const grant = store.plans.find((p) => p.id === planId);
  if (!grant) return undefined;
  if (grant.status === 'done') return { ok: false, code: 'plan_done', message: '计划已完成，无需取消', grant };
  grant.status = 'cancelled';
  grant.reason = reason;
  savePlans(root, store);
  return { ok: true, code: 'ok', message: '已取消整份计划，剩余步骤全部作废', grant };
}
