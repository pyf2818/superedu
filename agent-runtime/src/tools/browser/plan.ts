/**
 * 填报计划：把「要往哪个站点填什么」先固定下来，人工确认后才允许提交。
 * 计划指纹绑定站点、URL 与字段内容，改了任何一项都得重新确认。
 */
import type { BrowserFieldPlan, BrowserFillPlan, BrowserSiteRule } from '../../../../packages/sdk/src/index.ts';
import { decideSite, planFields } from './policy.ts';
import { sha256Of } from './receipt.ts';

/** 计划指纹：字段顺序无关，但字段名、值、URL、站点一个都不能变 */
export function planHashOf(url: string, fields: Array<{ name: string; value: string }>): string {
  const canonical = {
    url: url.trim(),
    fields: [...fields].map((f) => ({ name: f.name.trim(), value: String(f.value) })).sort((a, b) => (a.name < b.name ? -1 : 1)),
  };
  return sha256Of(JSON.stringify(canonical));
}

export type PlanBuildResult =
  | { ok: true; plan: BrowserFillPlan; skipped: string[] }
  | { ok: false; error: string; message: string };

export function buildFillPlan(input: {
  goal: string;
  url: string;
  fields: BrowserFieldPlan[];
  rules: BrowserSiteRule[];
  now?: string;
}): PlanBuildResult {
  const decision = decideSite(input.url, input.rules);
  if (!decision.ok) return { ok: false, error: decision.error, message: decision.message };
  const { accepted, skipped } = planFields(input.fields);
  if (accepted.length === 0) {
    return { ok: false, error: 'no_field', message: '没有任何可填字段：请至少给出一项字段名与值（口令、验证码、支付与证件类字段一律不代填）' };
  }
  const url = decision.url;
  const plan: BrowserFillPlan = {
    planId: 'p-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
    url,
    goal: input.goal.trim() || '按给定字段填报',
    site: decision.rule?.label ?? decision.host,
    fields: accepted,
    planHash: planHashOf(url, accepted),
    createdAt: input.now ?? new Date().toISOString(),
    note: '本计划只包含上述字段；提交前请逐项核对，口令与验证码类字段需本人现场输入。',
  };
  return { ok: true, plan, skipped: skipped.map((s) => s.name + '：' + s.skipped) };
}

/** 提交前的指纹复核：调用方必须带回与计划一致的值，改一个字符就算不一致 */
export function confirmPlan(input: {
  planId: string;
  planHash: string;
  url: string;
  fields: Array<{ name: string; value: string }>;
}): { ok: true } | { ok: false; error: string; message: string } {
  const actual = planHashOf(input.url, input.fields);
  if (!input.planHash) return { ok: false, error: 'confirm_required', message: '提交属不可逆动作：请先由人工确认填报计划，并把计划指纹 planHash 一并回传' };
  if (actual !== input.planHash) return { ok: false, error: 'plan_mismatch', message: '计划指纹与当前字段不一致（URL 或字段值已变化），请重新生成计划并确认' };
  return { ok: true };
}