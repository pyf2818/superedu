/** 电脑控制工具：观察 / 计划（演示）/ 步骤回看 / 执行（如实报告通道状态） */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolContext } from '../../core/types.ts';
import type { ToolSpec } from '../types.ts';
import { str } from '../types.ts';
import { assertAllowed, riskOf, whitelist } from './guard.ts';
import { buildPlan, planDigest, type DemoPlan } from './plan.ts';
import { captureScreen, probeDesktop, screenPath } from './desktop.ts';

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
    description: '观察真实桌面（只读）：读取当前窗口列表与前台窗口标题，可选截取整屏留证；不做任何点击与键入',
    producesArtifact: false,
    parameters: {
      capture: { type: 'boolean', description: '是否同时截取当前整屏（存到工作区 .cockpit 下）' },
    },
    async handler(args, ctx) {
      const probe = probeDesktop();
      if (!probe.available) {
        return {
          ok: false,
          digest: '桌面观察通道不可用：' + (probe.error ?? '未知原因') + '（能力边界，不是操作失败）',
          error: 'desktop_unavailable',
          data: { available: false, channel: probe.channel, platform: probe.platform, windows: [] },
        };
      }
      const wantCapture = args.capture === true;
      const shot = wantCapture ? captureScreen(screenPath(ctx.workspace.root)) : undefined;
      const titles = probe.windows.slice(0, 8).map((w) => w.title).join('；');
      return {
        ok: true,
        digest: '读取真实桌面：' + probe.windows.length + ' 个窗口，前台为「' + (probe.foreground || '未识别') + '」' +
          (probe.windows.length ? '；含 ' + titles + (probe.windows.length > 8 ? ' 等' : '') : '') +
          (shot ? (shot.ok ? '；已留存屏幕截图（' + shot.bytes + ' 字节，' + shot.size + '）' : '；截图失败：' + shot.error) : ''),
        data: {
          available: true,
          channel: probe.channel,
          platform: probe.platform,
          foreground: probe.foreground,
          windows: probe.windows,
          sampledAt: probe.sampledAt,
          screen: shot?.ok ? { path: shot.path, bytes: shot.bytes, size: shot.size } : null,
        },
      };
    },
  },
  {
    name: 'computer.screen',
    description: '截取当前整屏并留证（只读）：返回截图路径与字节数，供执行前后对照',
    producesArtifact: false,
    parameters: {},
    async handler(_args, ctx) {
      const shot = captureScreen(screenPath(ctx.workspace.root));
      if (!shot.ok) {
        return { ok: false, digest: '屏幕截图失败：' + (shot.error ?? '未知原因'), error: 'capture_failed', data: { available: false, error: shot.error } };
      }
      return {
        ok: true,
        digest: '已截取整屏 ' + (shot.size ?? '') + '，PNG ' + shot.bytes + ' 字节，存于 ' + shot.path,
        data: { available: true, path: shot.path, bytes: shot.bytes, size: shot.size },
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
      // 纯观察清单（L0）：观察通道已接入，可以真做——读窗口、留截图，不碰键鼠
      if (plan.steps.every((s) => s.action.kind === 'observe')) {
        const probe = probeDesktop();
        if (!probe.available) {
          appendAudit(ctx, { action: 'computer.execute', planFile: fileName, outcome: 'error', channel: probe.channel, error: probe.error });
          return { ok: false, digest: '执行失败：桌面观察通道不可用（' + (probe.error ?? '未知原因') + '），未做任何操作', error: 'desktop_unavailable' };
        }
        const shot = captureScreen(screenPath(ctx.workspace.root));
        appendAudit(ctx, {
          action: 'computer.execute', planFile: fileName, outcome: 'ok',
          channel: probe.channel, steps: plan.steps.length, topRisk: top, windows: probe.windows.length, screen: shot.path ?? null,
        });
        return {
          ok: true,
          digest: '已执行纯观察清单：读到 ' + probe.windows.length + ' 个真实窗口，前台「' + (probe.foreground || '未识别') + '」' +
            (shot.ok ? '，截图已留存 ' + shot.bytes + ' 字节' : '，截图失败：' + shot.error),
          data: { planFile: fileName, channel: probe.channel, foreground: probe.foreground, windows: probe.windows, screen: shot.ok ? shot.path : null },
        };
      }
      appendAudit(ctx, { action: 'computer.execute', planFile: fileName, outcome: 'denied', steps: plan.steps.length, topRisk: top, channel: 'local_agent_required' });
      return {
        ok: false,
        digest: '未执行键鼠动作：真实键鼠通道已接入（教师机本地代理），但按设计必须逐个动作授权，一次一个、5 分钟内有效——'
          + '请走电脑控制通道：POST /channel/computer/actions 生成授权（含动作与预期窗口指纹），再 POST /channel/computer/actions/<id>/run 带同一指纹执行。'
          + '本清单已存档 ' + fileName + '，审计已登记。纯观察类清单现在可以直接执行',
        error: 'input_requires_authorization',
        data: { planFile: fileName, steps: plan.steps.length, topRisk: top, channel: 'local_agent_required' },
      };
    },
  },
];
