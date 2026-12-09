/**
 * 浏览器通道工具：能做什么、填了什么、提交成没成，全部以真实浏览器结果为准。
 * 提交属 L3（不可逆），内核会在调用前停下来等人工确认；本文件不提供任何绕过审批的入口。
 */
import type { BrowserFieldPlan } from '../../../../packages/sdk/src/index.ts';
import type { ToolContext } from '../../core/types.ts';
import type { ToolSpec } from '../types.ts';
import { str } from '../types.ts';
import { probeBrowser } from './cdp.ts';
import { buildFillPlan, planHashOf } from './plan.ts';
import { redlines, siteRules } from './policy.ts';
import { runBrowserTask } from './run.ts';
import { channelDir, evidenceDir, loadSchoolSites, profileDir, savePlan } from './store.ts';

/** 字段入参统一走 JSON 字符串：工具参数只支持标量，数组用 JSON 表达最稳 */
function parseFields(raw: string): { ok: true; fields: BrowserFieldPlan[] } | { ok: false; message: string } {
  if (!raw.trim()) return { ok: false, message: 'fields 不能为空：请给出 [{"name":"字段名","value":"值","source":"来源"}]' };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return { ok: false, message: 'fields 必须是数组' };
    const fields: BrowserFieldPlan[] = [];
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null) continue;
      const rec = item as Record<string, unknown>;
      const name = typeof rec.name === 'string' ? rec.name : '';
      if (!name) continue;
      fields.push({ name, value: rec.value === undefined ? '' : String(rec.value), source: typeof rec.source === 'string' ? rec.source : '用户给定' });
    }
    return fields.length ? { ok: true, fields } : { ok: false, message: 'fields 里没有有效字段名' };
  } catch {
    return { ok: false, message: 'fields 不是合法 JSON' };
  }
}

export const browserTools: ToolSpec[] = [
  {
    name: 'browser.policy',
    description: '列出浏览器通道的真实状态与边界：本机是否真有可驱动的浏览器、站点白名单、永久禁止代填的字段类别（只读）',
    producesArtifact: false,
    parameters: {},
    async handler(_args, ctx: ToolContext) {
      const probe = await probeBrowser();
      const sites = siteRules(loadSchoolSites(ctx.workspace.root));
      return {
        ok: true,
        digest: probe.binary
          ? '浏览器通道就绪：' + probe.version + '；站点 ' + sites.length + ' 条、红线字段 ' + redlines().length + ' 类'
          : '浏览器通道不可用：本机未检测到浏览器（站点规则 ' + sites.length + ' 条仍在，执行会如实拒绝）',
        data: {
          state: probe.binary ? 'ready' : 'browser_missing',
          browser: probe.version,
          engine: probe.binary?.engine ?? 'none',
          profile: profileDir(ctx.workspace.root),
          evidenceDir: evidenceDir(ctx.workspace.root),
          channelDir: channelDir(ctx.workspace.root),
          sites,
          redlines: redlines(),
        },
      };
    },
  },
  {
    name: 'browser.fill',
    description: '在真实浏览器里打开白名单站点，按给定字段逐项填报并回读核对值，截图留证；不点提交（L2）',
    producesArtifact: false,
    parameters: {
      url: { type: 'string', description: '目标页面地址（必须命中站点白名单）', required: true },
      fields: { type: 'string', description: 'JSON 数组：[{"name":"字段名","value":"值","source":"值来自哪里"}]', required: true },
      goal: { type: 'string', description: '这次填报要达成什么（写进报告与留痕）' },
    },
    async handler(args, ctx) {
      const url = str(args, 'url').trim();
      if (!url) return { ok: false, digest: '缺少目标地址 url', error: 'url_required' };
      const parsed = parseFields(str(args, 'fields'));
      if (!parsed.ok) return { ok: false, digest: parsed.message, error: 'fields_invalid' };
      const out = await runBrowserTask({
        workspaceRoot: ctx.workspace.root, url, goal: str(args, 'goal') || '按给定字段填报',
        fields: parsed.fields, submit: false, actor: ctx.user.id, taskId: ctx.taskId,
      });
      if (!out.ok) return { ok: false, digest: out.message, error: out.error };
      const report = out.report;
      const filled = report.fields.filter((f) => f.filled);
      return {
        ok: true,
        digest: '已在真实浏览器填报 ' + filled.length + ' 项（回读一致 ' + report.fields.filter((f) => f.filled && f.value !== '').length + ' 项），未点提交；证据 ' + report.evidence.length + ' 份、运行号 ' + report.runId,
        data: { runId: report.runId, url: report.url, fields: report.fields, evidence: report.evidence, steps: report.steps, submitted: false },
      };
    },
  },
  {
    name: 'browser.submit',
    description: '在真实浏览器里填报并提交白名单站点表单，随后按受理号与回执页逐项校验（L3 不可逆，内核会先要人工确认）',
    producesArtifact: false,
    parameters: {
      url: { type: 'string', description: '目标页面地址（必须命中站点白名单）', required: true },
      fields: { type: 'string', description: 'JSON 数组：[{"name":"字段名","value":"值","source":"值来自哪里"}]', required: true },
      goal: { type: 'string', description: '这次提交要达成什么（写进报告与留痕）' },
      planId: { type: 'string', description: '已确认的填报计划号（留空则按本次字段生成一份计划并留档）' },
      planHash: { type: 'string', description: '计划指纹（与 planId 配套；留空则按本次字段计算）' },
    },
    async handler(args, ctx) {
      const url = str(args, 'url').trim();
      if (!url) return { ok: false, digest: '缺少目标地址 url', error: 'url_required' };
      const parsed = parseFields(str(args, 'fields'));
      if (!parsed.ok) return { ok: false, digest: parsed.message, error: 'fields_invalid' };
      let planId = str(args, 'planId').trim();
      let planHash = str(args, 'planHash').trim();
      if (!planId || !planHash) {
        // 内核路径的人工确认由 L3 审批门承担；这里把本次字段固化成计划并留档，便于事后复核
        const built = buildFillPlan({ goal: str(args, 'goal') || '按给定字段提交', url, fields: parsed.fields, rules: siteRules(loadSchoolSites(ctx.workspace.root)) });
        if (!built.ok) return { ok: false, digest: built.message, error: built.error };
        savePlan(ctx.workspace.root, built.plan);
        planId = built.plan.planId;
        planHash = built.plan.planHash || planHashOf(built.plan.url, built.plan.fields);
      }
      const out = await runBrowserTask({
        workspaceRoot: ctx.workspace.root, url, goal: str(args, 'goal') || '按给定字段提交',
        fields: parsed.fields, submit: true, planId, planHash, actor: ctx.user.id, taskId: ctx.taskId,
      });
      if (!out.ok) return { ok: false, digest: out.message, error: out.error };
      const receipt = out.report.receipt;
      return {
        ok: Boolean(receipt?.verified),
        digest: receipt?.verified
          ? '提交已回执并通过校验：受理号 ' + receipt.code + '（回执页哈希 ' + receipt.pageHash.slice(0, 12) + '…）'
          : '提交动作已发生但回执校验未通过：' + (receipt?.checks.filter((c) => !c.ok).map((c) => c.name).join('、') ?? '未取到回执页'),
        data: { runId: out.report.runId, planId, submitted: true, receipt, evidence: out.report.evidence, steps: out.report.steps },
        error: receipt?.verified ? undefined : 'receipt_unverified',
      };
    },
  },
];