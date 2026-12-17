/**
 * 浏览器通道执行路由：填报（L2）与提交（L3）、运行历史、证据文件。
 * 提交必须带回人工确认过的计划指纹；证据文件按真实字节返回，前端据此核对哈希。
 */
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import type { BrowserFieldPlan } from '../../../../packages/sdk/src/index.ts';
import { evidencePath, listRuns, readRun, runBrowserTask } from '../../../../agent-runtime/src/index.ts';
import { preflightGuiRun, runGuiBrowserTask, type GuiApprovalBroker } from '../../../../agent-runtime/src/index.ts';
import type { ModelProvider } from '../../../../agent-runtime/src/models/provider.ts';
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson, sseComment, sseHead, sseSend } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';

const ROLES = ['teacher', 'org_admin', 'auditor'] as const;
/** 审批（放行/拒绝 L3 动作）只允许管理角色：不能让学生替别人点头放行提交 */
const APPROVAL_ROLES = ['teacher', 'org_admin'] as const;
const SANDBOX_CSP = "sandbox; default-src 'none'; img-src data:";

const STATUS: Record<string, number> = {
  site_not_allowed: 403, bad_scheme: 403, bad_url: 400,
  confirm_required: 400, plan_mismatch: 409, plan_not_found: 404,
  no_field: 400, fields_invalid: 400, browser_missing: 503, page_not_ready: 502,
};

function parseFields(raw: unknown): BrowserFieldPlan[] {
  if (!Array.isArray(raw)) return [];
  const out: BrowserFieldPlan[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    const name = asString(rec.name).trim();
    if (!name) continue;
    out.push({ name, value: asString(rec.value), source: asString(rec.source, '用户给定') });
  }
  return out;
}

export function registerChannelRunRoutes(
  router: Router,
  workspaceRoot: string,
  audit: AuditStore,
  pickModel: (capability: 'fast.chat') => ModelProvider | undefined,
  approvals: GuiApprovalBroker,
): void {
  /** 执行一次真实填报/提交：是否提交由 submit 决定，提交必须带 planId + planHash */
  router.post('/api/v1/channel/browser/runs', async ({ req, res, identity }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const submit = body.submit === true;
    const actor = identity?.userId ?? 'anonymous';
    const outcome = await runBrowserTask({
      workspaceRoot,
      url: asString(body.url).trim(),
      goal: asString(body.goal) || (submit ? '按给定字段提交' : '按给定字段填报'),
      fields: parseFields(body.fields),
      submit,
      planId: asString(body.planId).trim(),
      planHash: asString(body.planHash).trim(),
      actor,
    });
    audit.record({
      actor: { id: actor, role: identity?.role ?? 'teacher', name: identity?.name ?? '' },
      action: submit ? 'channel.browser.submit' : 'channel.browser.fill',
      target: asString(body.url).trim(),
      outcome: outcome.ok ? 'ok' : 'error',
      detail: {
        error: outcome.ok ? '' : outcome.error,
        runId: outcome.ok ? outcome.report.runId : '',
        receiptCode: outcome.ok ? outcome.report.receipt?.code ?? '' : '',
        verified: outcome.ok ? Boolean(outcome.report.receipt?.verified) : false,
      },
    });
    if (!outcome.ok) {
      sendJson(res, STATUS[outcome.error] ?? 400, { ok: false, error: outcome.error, message: outcome.message, report: null });
      return;
    }
    sendJson(res, 200, { ok: true, report: outcome.report, error: '', message: outcome.report.note });
  }, { roles: [...ROLES] });

  /**
   * GUI 模式：模型看着页面一步步决定（观察序列化 + 动作空间 + 单步循环）。
   * 与固定计划填报并行存在，互不影响；离线脚本模型会被明确拒绝，不假装跑通。
   *
   * 支持两种送达方式：默认一次性返回 JSON；`?stream=1`（或 Accept: text/event-stream）边跑边推每个动作，
   * 前端因此能显示「第 N 步点了什么」，而不是等整轮结束。前置检查在写 SSE 头之前完成，失败仍能返回真实状态码。
   */
  router.post('/api/v1/channel/browser/gui-runs', async ({ req, res, identity, query }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const url = asString(body.url).trim();
    const goal = asString(body.goal).trim();
    if (!url || !goal) {
      sendJson(res, 400, { error: 'url_goal_required', message: '请给出目标网址与任务目标' });
      return;
    }
    const budgetRaw = Number(body.budget ?? 6);
    const budget = Number.isFinite(budgetRaw) ? budgetRaw : 6;
    const actor = identity?.userId ?? 'anonymous';
    const provider = pickModel('fast.chat');
    if (!provider) {
      audit.record({
        actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'teacher', name: identity?.name ?? '' },
        action: 'channel.browser.gui',
        target: url,
        outcome: 'error',
        detail: { error: 'gui_model_required', model: '未配置模型' },
      });
      sendJson(res, 409, {
        ok: false,
        error: 'gui_model_required',
        message: 'GUI 模式需要一个真实可用模型：请先在设置里配置模型并重启后端服务',
        report: null,
      });
      return;
    }
    const record = (outcome: { ok: boolean; error?: string; status?: string; steps?: number }): void => {
      audit.record({
        actor: { id: actor, role: identity?.role ?? 'teacher', name: identity?.name ?? '' },
        action: 'channel.browser.gui',
        target: url,
        outcome: outcome.ok && outcome.status === 'completed' ? 'ok' : 'error',
        detail: {
          error: outcome.error ?? '',
          runId: outcome.status ? (outcome as { runId?: string }).runId ?? '' : '',
          status: outcome.status ?? '',
          steps: outcome.steps ?? 0,
          model: provider.label,
        },
      });
    };
    const pre = preflightGuiRun({ workspaceRoot, url, provider });
    if (!pre.ok) {
      record({ ok: false, error: pre.error });
      const code = pre.error === 'gui_model_required' ? 409 : STATUS[pre.error] ?? 400;
      sendJson(res, code, { ok: false, error: pre.error, message: pre.message, report: null });
      return;
    }
    const wantsStream = query.get('stream') === '1' || String(req.headers.accept ?? '').includes('text/event-stream');

    if (!wantsStream) {
      const outcome = await runGuiBrowserTask({
        workspaceRoot, url, goal, actor, provider, budget,
        approve: (action, ctx) => approvals.request({ id: ctx.approvalId, runId: ctx.runId, action, url: pre.url }),
      });
      record(outcome.ok
        ? { ok: true, status: outcome.report.status, steps: outcome.report.steps.length }
        : { ok: false, error: outcome.error });
      if (!outcome.ok) {
        const code = outcome.error === 'gui_model_required' ? 409 : STATUS[outcome.error] ?? 400;
        sendJson(res, code, { ok: false, error: outcome.error, message: outcome.message, report: null });
        return;
      }
      sendJson(res, 200, { ok: true, report: outcome.report, error: '', message: outcome.report.note });
      return;
    }

    // 逐步推送：先发 start，再把循环里的每个事件原样转发，最后发一次汇总结果
    sseHead(res);
    sseComment(res, 'connected');
    let seq = 0;
    let closed = false;
    req.on('close', () => { closed = true; });
    const emit = (payload: unknown): void => {
      if (closed) return;
      seq += 1;
      sseSend(res, seq, payload);
    };
    emit({ type: 'gui.start', url: pre.url, goal, model: provider.label });
    const outcome = await runGuiBrowserTask({
      workspaceRoot, url, goal, actor, provider, budget,
      onEvent: (event) => emit(event),
      // 需要人工确认时挂起，等审批接口放行；超时或拒绝都不执行
      approve: (action, ctx) => approvals.request({ id: ctx.approvalId, runId: ctx.runId, action, url: pre.url }),
    });
    if (outcome.ok) {
      emit({ type: 'gui.result', ok: true, report: outcome.report, message: outcome.report.note });
      record({ ok: true, status: outcome.report.status, steps: outcome.report.steps.length });
    } else {
      emit({ type: 'gui.error', ok: false, error: outcome.error, message: outcome.message });
      record({ ok: false, error: outcome.error });
    }
    if (!closed) res.end();
  }, { roles: [...ROLES] });

  /** 待审清单：界面据此知道「现在等谁点头」。审批属管理动作，只限管理角色（学生/审计员看不了） */
  router.get('/api/v1/channel/browser/gui-runs/approvals', ({ res }) => {
    const items = approvals.list().slice(-30);
    sendJson(res, 200, { items, pending: approvals.pending().length });
  }, { roles: [...APPROVAL_ROLES] });

  /** 放行或拒绝一个 L3 动作：只认同 runId 的挂起项，审计员不参与决定 */
  router.post('/api/v1/channel/browser/gui-runs/:runId/approvals/:approvalId', async ({ req, res, params, identity }) => {
    let body: Record<string, unknown> = {};
    try {
      body = await readBody(req);
    } catch {
      body = {};
    }
    const decision = asString(body.decision);
    if (decision !== 'approve' && decision !== 'reject') {
      sendJson(res, 400, { error: 'bad_decision', message: '请明确 approve 或 reject，不做默认放行' });
      return;
    }
    const actor = identity?.userId ?? 'anonymous';
    const result = approvals.decide(params.runId ?? '', params.approvalId ?? '', decision, actor);
    audit.record({
      actor: { id: actor, role: identity?.role ?? 'teacher', name: identity?.name ?? '' },
      action: 'channel.browser.gui.approval',
      target: params.approvalId ?? '',
      outcome: result.ok ? 'ok' : 'error',
      detail: {
        runId: params.runId ?? '',
        decision,
        error: result.ok ? '' : result.error,
        status: result.ok ? result.approval.status : '',
      },
    });
    if (!result.ok) {
      const code = result.error === 'approval_not_found' ? 404 : result.error === 'run_mismatch' ? 409 : 409;
      sendJson(res, code, { ok: false, error: result.error, message: '这个审批号不属于该次运行，或已经处理过了' });
      return;
    }
    sendJson(res, 200, { ok: true, approval: result.approval });
  }, { roles: [...APPROVAL_ROLES] });
  router.get('/api/v1/channel/browser/runs', ({ res }) => {
    const items = listRuns(workspaceRoot);
    sendJson(res, 200, {
      items, count: items.length,
      submitted: items.filter((r) => r.submitted).length,
      verified: items.filter((r) => r.verified).length,
    });
  }, { roles: [...ROLES] });

  router.get('/api/v1/channel/browser/runs/:id', ({ res, params }) => {
    const report = readRun(workspaceRoot, params.id ?? '');
    if (!report) {
      sendJson(res, 404, { error: 'not_found', message: '没有这次运行记录' });
      return;
    }
    sendJson(res, 200, report);
  }, { roles: [...ROLES] });

  /** 证据文件：截图按二进制返回，页面文本按文本返回；HTML 证据同样套 sandbox CSP，避免取到同源能力 */
  router.get('/api/v1/channel/browser/evidence/:runId/:file', ({ res, params }) => {
    const abs = evidencePath(workspaceRoot, params.runId ?? '', params.file ?? '');
    if (!abs) {
      sendJson(res, 404, { error: 'not_found', message: '证据文件不存在' });
      return;
    }
    const ext = extname(abs).toLowerCase();
    const type = ext === '.png' ? 'image/png' : ext === '.html' ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8';
    const body = readFileSync(abs);
    const headers: Record<string, string> = {
      'Content-Type': type,
      'Content-Length': String(body.length),
      'Cache-Control': 'no-store',
    };
    if (ext === '.html') headers['Content-Security-Policy'] = SANDBOX_CSP;
    res.writeHead(200, headers);
    res.end(body);
  }, { roles: [...ROLES] });
}