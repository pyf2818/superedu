/**
 * 浏览器通道执行路由：填报（L2）与提交（L3）、运行历史、证据文件。
 * 提交必须带回人工确认过的计划指纹；证据文件按真实字节返回，前端据此核对哈希。
 */
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import type { BrowserFieldPlan } from '../../../../packages/sdk/src/index.ts';
import { evidencePath, listRuns, readRun, runBrowserTask } from '../../../../agent-runtime/src/index.ts';
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';

const ROLES = ['teacher', 'org_admin', 'auditor'] as const;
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

export function registerChannelRunRoutes(router: Router, workspaceRoot: string, audit: AuditStore): void {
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