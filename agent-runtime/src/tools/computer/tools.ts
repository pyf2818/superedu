/** 电脑控制工具：观察 / 计划（演示）/ 步骤回看 / 执行（如实报告通道状态） */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolContext } from '../../core/types.ts';
import type { ToolSpec } from '../types.ts';
import { str } from '../types.ts';
import { assertAllowed, riskOf, whitelist } from './guard.ts';
import { buildPlan, planDigest, type DemoPlan } from './plan.ts';

function cockpitDir(root: string): string {
  return join(root, '.cockpit');
}

/** 没有指定计划文件时取最近一份：与汇总产物取最近一份的策略一致 */
function latestPlan(root: string): string | null {
  try {
    const dir = cockpitDir(root);
    const files = readdirSync(dir).filter((f) => /^plan-.*\.json$/.test(f));
    if (!files.length) return null;
    const newest = files.map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t)[0];
    return newest ? newest.f : null;
  } catch {
    return null;
  }
}

function readPlan(root: string, fileName: string): DemoPlan | null {
  const abs = join(cockpitDir(root), fileName);
  if (!existsSync(abs)) return null;
  try {
    return JSON.parse(readFileSync(abs, 'utf8')) as DemoPlan;
  } catch {
    return null;
  }
}

/** 电脑控制的留痕单独一个文件：与对外动作审计分开放，便于按类别核查 */
function appendAudit(ctx: ToolContext, entry: Record<string, unknown>): void {
  const dir = join(ctx.workspace.root, '.audit');
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, 'computer.jsonl'), JSON.stringify({
    at: new Date().toISOString(),
    taskId: ctx.taskId,
    actor: ctx.user.id,
    ...entry,
  }) + '\n', 'utf8');
}

export const computerTools: ToolSpec[] = [
  {
    name: 'computer.whitelist',
    description: '列出电脑控制的应用/站点白名单与永久禁止的动作类别（只读，用于执行前解释边界）',
    producesArtifact: false,
    parameters: {},
    async handler() {
      const list = whitelist();
      return {
        ok: true,
        digest: '白名单：应用 ' + list.apps.length + ' 项、站点 ' + list.sites.length + ' 项；另有 ' + list.blocked.length + ' 类动作永久禁止',
        data: list,
      };
    },
  },
  {
    name: 'computer.observe',
    description: '观察屏幕与窗口（只读）：当前版本未接入屏幕采集通道，会如实返回不可用，而不是编造窗口内容',
    producesArtifact: false,
    parameters: {},
    async handler() {
      return {
        ok: true,
        digest: '屏幕采集通道未接入：无法读取真实屏幕内容（能力边界，不是操作失败）。可先用 computer.plan 生成演示清单，确认后再等通道接入执行',
        data: {
          available: false,
          windows: [],
          channel: 'not_connected',
          note: '真实桌面通道需要本地代理程序与用户授权；未接入前一切「看到/点到了」的说法都不可信',
        },
      };
    },
  },
  {
    name: 'computer.plan',
    description: '把操作目标转成逐步演示清单（每步含风险级、预期影响、是否需确认），并落盘供驾驶舱回看；不做任何真实操作',
    producesArtifact: false,
    parameters: {
      goal: { type: 'string', description: '要完成的操作目标（如「把成绩表汇总后提交到平台」）', required: true },
      site: { type: 'string', description: '目标站点或应用（可选，需在白名单内）' },
    },
    async handler(args, ctx) {
      const goal = str(args, 'goal').trim();
      if (!goal) return { ok: false, digest: '缺少操作目标 goal', error: 'goal_required' };
      const plan = buildPlan(goal, str(args, 'site'));
      const dir = cockpitDir(ctx.workspace.root);
      mkdirSync(dir, { recursive: true });
      const fileName = 'plan-' + Date.now().toString(36) + '.json';
      writeFileSync(join(dir, fileName), JSON.stringify(plan, null, 2), 'utf8');
      return {
        ok: true,
        digest: planDigest(plan),
        data: { planFile: fileName, goal: plan.goal, mode: plan.mode, steps: plan.steps, approvals: plan.approvals, note: plan.note },
      };
    },
  },
  {
    name: 'computer.steps',
    description: '回看最近一次（或指定）演示清单的步骤与风险标注，用于执行前核对（只读）',
    producesArtifact: false,
    parameters: {
      planFile: { type: 'string', description: '计划文件名，留空取最近一份' },
    },
    async handler(args, ctx) {
      const fileName = str(args, 'planFile') || latestPlan(ctx.workspace.root);
      if (!fileName) return { ok: false, digest: '还没有生成的演示清单，请先执行 computer.plan', error: 'no_plan' };
      const plan = readPlan(ctx.workspace.root, fileName);
      if (!plan) return { ok: false, digest: '计划文件不可读：' + fileName, error: 'plan_unreadable' };
      return {
        ok: true,
        digest: '清单 ' + fileName + ' 共 ' + plan.steps.length + ' 步，其中 ' + plan.approvals + ' 步需人工确认',
        data: { planFile: fileName, goal: plan.goal, steps: plan.steps, note: plan.note },
      };
    },
  },
  {
    name: 'computer.execute',
    description: '按演示清单执行（L3 高风险，必须人工确认）：先校验白名单与禁止项，再如实报告通道状态；未接入通道时只留痕不执行',
    producesArtifact: false,
    parameters: {
      planFile: { type: 'string', description: '要执行的计划文件名，留空取最近一份' },
    },
    async handler(args, ctx) {
      const fileName = str(args, 'planFile') || latestPlan(ctx.workspace.root);
      if (!fileName) return { ok: false, digest: '没有可执行的计划，请先 computer.plan', error: 'no_plan' };
      const plan = readPlan(ctx.workspace.root, fileName);
      if (!plan) return { ok: false, digest: '计划文件不可读：' + fileName, error: 'plan_unreadable' };
      const blocked = plan.steps.filter((s) => !assertAllowed(s.action).ok);
      if (blocked.length) {
        appendAudit(ctx, { action: 'computer.execute', planFile: fileName, outcome: 'denied', blocked: blocked.map((s) => s.title) });
        return { ok: false, digest: '执行被拒绝：清单含 ' + blocked.length + ' 个被禁止/越界的动作（' + blocked.map((s) => s.title).join('；') + '）', error: 'blocked_action' };
      }
      const top = plan.steps.reduce((acc, s) => (riskOf(s.action).level > acc ? riskOf(s.action).level : acc), 'L0' as string);
      appendAudit(ctx, { action: 'computer.execute', planFile: fileName, outcome: 'error', steps: plan.steps.length, topRisk: top, channel: 'not_connected' });
      return {
        ok: false,
        digest: '未执行任何真实操作：真实桌面通道未接入（清单已存档 ' + fileName + '，审计已登记）。请在设置中心完成本地代理授权后再执行',
        error: 'channel_not_connected',
        data: { planFile: fileName, steps: plan.steps.length, topRisk: top, channel: 'not_connected' },
      };
    },
  },
];
