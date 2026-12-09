/**
 * 一次真实填报的完整编排：站点准入 → （提交前）计划指纹复核 → 驱动真实浏览器 → 填表 → 回读 → 提交 → 回执校验 → 证据与留痕。
 * 任何一步不成立就如实返回失败原因，不产生「看起来成功」的报告。
 */
import type { BrowserEvidence, BrowserFieldPlan, BrowserFieldState, BrowserRunReport, BrowserRunStep, BrowserSiteRule } from '../../../../packages/sdk/src/index.ts';
import type { BrowserBinary } from './cdp.ts';
import { closeTarget, connectCdp, findBrowser, launchBrowser, openTarget, withBrowserLock } from './cdp.ts';
import { decideSite, planFields, siteRules } from './policy.ts';
import { confirmPlan } from './plan.ts';
import { PAGE_SCRIPT, READ_FORM_SCRIPT, SUBMIT_SCRIPT, fillScript, readbackScript, type RawForm } from './probe.ts';
import { verifyReceipt } from './receipt.ts';
import { appendBrowserAudit, loadSchoolSites, profileDir, readPlan, saveRun, writeBinaryEvidence, writeEvidence } from './store.ts';

export interface RunRequest {
  workspaceRoot: string;
  url: string;
  goal: string;
  fields: BrowserFieldPlan[];
  submit: boolean;
  planId?: string;
  planHash?: string;
  actor: string;
  taskId?: string;
  extraSites?: BrowserSiteRule[];
  binary?: BrowserBinary | null;
  env?: Record<string, string | undefined>;
}

export type RunOutcome =
  | { ok: true; report: BrowserRunReport }
  | { ok: false; error: string; message: string };

const WAIT_READY_MS = 12000;
const WAIT_RECEIPT_MS = 12000;

interface Recorder { steps: BrowserRunStep[]; push(action: string, detail: string, status: BrowserRunStep['status']): void }

function recorder(): Recorder {
  const steps: BrowserRunStep[] = [];
  return {
    steps,
    push(action, detail, status) { steps.push({ index: steps.length + 1, action, detail, status }); },
  };
}

function fieldStates(raw: RawForm, accepted: BrowserFieldPlan[], filled: string[], skipped: BrowserFieldState[], readback: Record<string, string | null>): BrowserFieldState[] {
  const out = committed(skipped);
  for (const plan of accepted) {
    const rawField = raw.fields.find((f) => f.name === plan.name || f.id === plan.name);
    const actual = readback[plan.name];
    const didFill = filled.includes(plan.name);
    out.push({
      name: plan.name,
      label: rawField?.label ?? '',
      type: rawField?.type ?? 'unknown',
      required: Boolean(rawField?.required),
      filled: didFill,
      value: typeof actual === 'string' ? actual : '',
      skipped: didFill ? '' : '页面上未找到该字段或页面选项无匹配（值未写入）',
    });
  }
  return out;
}

function committed(skipped: BrowserFieldState[]): BrowserFieldState[] {
  return skipped.map((s) => ({ ...s }));
}

function auditFail(root: string, req: RunRequest, error: string, detail: string): void {
  appendBrowserAudit(root, { action: 'browser.run', outcome: 'error', error, detail, actor: req.actor, taskId: req.taskId ?? '', url: req.url });
}

export async function runBrowserTaskNow(req: RunRequest): Promise<RunOutcome> {
  const rec = recorder();
  const now = (): string => new Date().toISOString();
  const rules = siteRules(loadSchoolSites(req.workspaceRoot));
  const allRules = [...rules, ...(req.extraSites ?? [])];
  const decision = decideSite(req.url, allRules);
  if (!decision.ok) {
    auditFail(req.workspaceRoot, req, decision.error, decision.message);
    return { ok: false, error: decision.error, message: decision.message };
  }
  rec.push('站点准入', '命中白名单规则：' + (decision.rule?.label ?? decision.host), 'ok');

  const { accepted, skipped } = planFields(req.fields);
  if (accepted.length === 0) {
    const message = '没有任何可填字段：口令、验证码、支付与证件类字段一律不代填';
    auditFail(req.workspaceRoot, req, 'no_field', message);
    return { ok: false, error: 'no_field', message };
  }
  if (skipped.length) rec.push('红线字段排除', skipped.map((s) => s.name + '（' + s.skipped + '）').join('；'), 'skipped');

  if (req.submit) {
    const confirm = confirmPlan({ planId: req.planId ?? '', planHash: req.planHash ?? '', url: req.url, fields: accepted });
    if (!confirm.ok) {
      auditFail(req.workspaceRoot, req, confirm.error, confirm.message);
      return { ok: false, error: confirm.error, message: confirm.message };
    }
    const saved = req.planId ? readPlan(req.workspaceRoot, req.planId) : null;
    if (!saved || saved.planHash !== req.planHash) {
      const message = '未找到与本次提交一致的填报计划：请先创建计划并人工确认后再提交';
      auditFail(req.workspaceRoot, req, 'plan_not_found', message);
      return { ok: false, error: 'plan_not_found', message };
    }
    rec.push('提交前人工确认', '计划 ' + saved.planId + ' 指纹复核通过（' + saved.planHash.slice(0, 12) + '…）', 'ok');
  }

  const binary = req.binary === undefined ? findBrowser(req.env) : req.binary;
  if (!binary) {
    const message = '本机未检测到可驱动的浏览器：通道如实报告不可用（可用 SUPEREDU_BROWSER_PATH 指定浏览器路径）';
    auditFail(req.workspaceRoot, req, 'browser_missing', message);
    return { ok: false, error: 'browser_missing', message };
  }

  const runId = 'r-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  const startedAt = now();
  const browser = await launchBrowser({ profileDir: profileDir(req.workspaceRoot), binary });
  let targetId = '';
  try {
    const target = await openTarget(browser.port, decision.url);
    targetId = target.targetId;
    const session = await connectCdp(target.wsUrl);
    rec.push('打开目标页', '隔离实例（' + browser.version + '）打开 ' + decision.url, 'ok');
    const raw = await waitForm(session);
    if (!raw) {
      await closeTarget(browser.port, targetId);
      session.close();
      auditFail(req.workspaceRoot, req, 'page_not_ready', '目标页在超时内未出现可填表单');
      return { ok: false, error: 'page_not_ready', message: '目标页在 ' + WAIT_READY_MS / 1000 + ' 秒内未渲染出可填表单，未做任何填写' };
    }
    const names = accepted.map((f) => f.name);
    const fillOut = await session.evalValue<{ filled: string[]; missing: string[]; failed: string[] }>(fillScript(accepted));
    const readback = await session.evalValue<Record<string, string | null>>(readbackScript(names));
    rec.push('填写字段', '写入 ' + fillOut.filled.length + ' 项，未找到 ' + fillOut.missing.length + ' 项，失败 ' + fillOut.failed.length + ' 项', fillOut.failed.length ? 'failed' : 'ok');
    rec.push('回读核对', '从页面读回 ' + names.length + ' 项实际值', 'ok');
    const shot = await session.send('Page.captureScreenshot', { format: 'png' });
    const png = shotPng(shot);
    const evidence: BrowserEvidence[] = [
      writeEvidence(req.workspaceRoot, runId, 'text', 'form.txt', raw.fields.map((f) => f.name + '\t' + f.type + '\t' + String(readback[f.name] ?? '')).join('\n')),
    ];
    if (png) evidence.push(writeBinaryEvidence(req.workspaceRoot, runId, 'filled.png', png));

    const fields = fieldStates(raw, accepted, fillOut.filled, skipped, readback);

    const report: BrowserRunReport = {
      runId, planId: req.planId ?? '', goal: req.goal, site: decision.rule?.label ?? decision.host, url: decision.url,
      submitted: false, fields, receipt: null, evidence, steps: rec.steps, actor: req.actor,
      startedAt, endedAt: now(),
      note: '仅填报未提交：可在真实页面上人工复核后再决定是否提交',
    };

    if (req.submit) {
      const out = await submitAndVerify(session, raw.url, accepted, rec);
      report.submitted = true;
      report.receipt = out.receipt;
      report.note = out.note;
      if (out.html.length) evidence.push(writeEvidence(req.workspaceRoot, runId, 'html', 'receipt.html', out.html));
      if (out.text.length) evidence.push(writeEvidence(req.workspaceRoot, runId, 'text', 'receipt.txt', out.text));
      if (out.png) evidence.push(writeBinaryEvidence(req.workspaceRoot, runId, 'receipt.png', out.png));
    }
    report.steps = rec.steps;
    report.endedAt = now();
    saveRun(req.workspaceRoot, report);
    appendBrowserAudit(req.workspaceRoot, {
      action: req.submit ? 'browser.submit' : 'browser.fill', outcome: report.receipt?.verified === false ? 'error' : 'ok',
      runId, actor: req.actor, taskId: req.taskId ?? '', url: decision.url, site: report.site,
      submitted: report.submitted, receiptCode: report.receipt?.code ?? '', pageHash: report.receipt?.pageHash ?? '',
      evidence: evidence.map((e) => e.file + ' ' + e.sha256.slice(0, 12)),
    });
    session.close();
    await closeTarget(browser.port, targetId);
    return { ok: true, report };
  } finally {
    await browser.close();
  }
}

/** 等页面渲染出表单：轮询求值，超时即返回 null，不猜「大概加载好了」 */
async function waitForm(session: Awaited<ReturnType<typeof connectCdp>>): Promise<RawForm | null> {
  const started = Date.now();
  let raw = await session.evalValue<RawForm>(READ_FORM_SCRIPT);
  while (!raw.ready && Date.now() - started < WAIT_READY_MS) {
    await new Promise((r) => setTimeout(r, 400));
    raw = await session.evalValue<RawForm>(READ_FORM_SCRIPT);
  }
  return raw.ready ? raw : null;
}

function shotPng(result: unknown): Uint8Array | null {
  if (typeof result !== 'object' || result === null) return null;
  const data = (result as { data?: string }).data;
  return data ? new Uint8Array(Buffer.from(data, 'base64')) : null;
}

interface SubmitOutcome { receipt: BrowserRunReport['receipt']; note: string; text: string; html: string; png: Uint8Array | null }

/** 提交并取回执：点真实提交控件 → 等页面变化 → 读回执全文 → 逐项校验 */
async function submitAndVerify(
  session: Awaited<ReturnType<typeof connectCdp>>,
  formUrl: string,
  accepted: BrowserFieldPlan[],
  rec: Recorder,
): Promise<SubmitOutcome> {
  const clicked = await session.evalValue<{ method: string; text: string }>(SUBMIT_SCRIPT);
  rec.push('提交', clicked.method === 'none' ? '页面上没有可点的提交控件' : '点击「' + clicked.text + '」（' + clicked.method + '）', clicked.method === 'none' ? 'failed' : 'ok');
  const started = Date.now();
  let page = await session.evalValue<{ url: string; title: string; text: string; html: string }>(PAGE_SCRIPT);
  while (page.url === formUrl && Date.now() - started < WAIT_RECEIPT_MS) {
    await new Promise((r) => setTimeout(r, 400));
    page = await session.evalValue<{ url: string; title: string; text: string; html: string }>(PAGE_SCRIPT);
  }
  const receipt = verifyReceipt({
    text: page.text, url: page.url, title: page.title, formUrl,
    expected: accepted.map((f) => ({ name: f.name, value: f.value })),
    capturedAt: new Date().toISOString(),
  });
  rec.push('回执校验', receipt.verified ? '受理号 ' + receipt.code + '，回执页哈希已留档' : '回执校验未通过：' + receipt.checks.filter((c) => !c.ok).map((c) => c.name).join('、'), receipt.verified ? 'ok' : 'failed');
  const shot = await session.send('Page.captureScreenshot', { format: 'png' });
  return {
    receipt,
    note: receipt.verified ? '提交已获回执并校验通过（受理号 ' + receipt.code + '）' : '提交动作已发生，但回执校验未通过：请按 checks 逐项人工复核',
    text: page.text,
    html: page.html.slice(0, 200000),
    png: shotPng(shot),
  };
}/** 对外入口：与 PDF 导出等其它浏览器任务共用同一把锁，避免互相抢同一个隔离 profile */
export function runBrowserTask(req: RunRequest): Promise<RunOutcome> {
  return withBrowserLock(() => runBrowserTaskNow(req));
}