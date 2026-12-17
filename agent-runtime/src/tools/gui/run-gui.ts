/**
 * GUI 模式的真实执行编排：站点准入 → 起真浏览器 → 快照观察 → 模型逐步决策 → 执行 → 证据与留痕。
 *
 * 与「固定计划填报」的关系：填报流程仍走 run.ts（字段级红线、计划指纹那套不动）；
 * 这里走的是「模型看着页面决定下一步」，用于页面结构不确定、字段名不一致、要跨页的任务。
 *
 * 三条硬边界：
 *  1. 离线脚本模型不能当 GUI 决策者（它不会按动作空间输出 JSON），直接拒绝，不假装跑通；
 *  2. 提交类动作（L3）一律没有默认审批，必须调用方显式给 approve，否则拒绝；
 *  3. 只认白名单站点，句柄失效即停，不猜元素。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ModelProvider } from '../../models/provider.ts';
import { runGuiLoop, type GuiEvent } from '../../core/gui-loop.ts';

/** 需要人工确认时先广播一帧，让界面知道「点哪个审批号」；审批本身走独立接口 */
export interface GuiApprovalRequestEvent {
  type: 'gui.approval_request';
  step: number;
  approvalId: string;
  runId: string;
  action: GuiAction;
  target: string;
}

export type GuiRunEvent = GuiEvent | GuiApprovalRequestEvent;
import { actionPrompt, type GuiAction } from './action-space.ts';
import { createCdpGuiDriver } from './cdp-driver.ts';
import { closeTarget, connectCdp, findBrowser, launchBrowser, openTarget, type BrowserBinary } from '../browser/cdp.ts';
import { decideSite, siteRules } from '../browser/policy.ts';
import { appendBrowserAudit, loadSchoolSites, profileDir, writeBinaryEvidence } from '../browser/store.ts';

export interface GuiRunRequest {
  workspaceRoot: string;
  url: string;
  goal: string;
  actor: string;
  provider: ModelProvider;
  env?: Record<string, string | undefined>;
  budget?: number;
  /** L3 动作的放行回调：由调用方挂起并等待人工决定；不给就是一律拒绝 */
  approve?: (action: GuiAction, ctx: { approvalId: string; runId: string }) => Promise<boolean>;
  onEvent?: (event: GuiRunEvent) => void;
}

export interface GuiRunStep {
  index: number;
  action: string;
  detail: string;
  status: 'ok' | 'error' | 'denied';
}

export interface GuiRunReport {
  runId: string;
  url: string;
  site: string;
  goal: string;
  status: string;
  steps: GuiRunStep[];
  history: string[];
  screenshot: { file: string; bytes: number; sha256: string } | null;
  model: string;
  actor: string;
  startedAt: string;
  endedAt: string;
  note: string;
  /** 观察来源：axtree（CDP 可访问性树）或 dom（回退快照） */
  observationSource?: 'axtree' | 'dom';
  /** 提交回执三重校验结果，未发生提交时为空 */
  receipt?: { ok: boolean; code: string; message: string; checks: Record<string, boolean> };
}

export type GuiRunOutcome = { ok: true; report: GuiRunReport } | { ok: false; error: string; message: string };

/** 从模型输出里取出第一个 JSON 对象：容忍 ```json 围栏与前后废话，取不到就交给调用方报错 */
export function extractActionJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fenced ? fenced[1] ?? '' : text;
  const start = body.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  for (let i = start; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(body.slice(start, i + 1)) as unknown;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/** 前置检查：站点准入、模型能力、浏览器可用性。必须在写 SSE 头之前跑完，否则无法如实返回错误码 */
export type GuiPreflight =
  | { ok: true; url: string; site: string; binary: BrowserBinary }
  | { ok: false; error: string; message: string };

export function preflightGuiRun(req: { workspaceRoot: string; url: string; provider: ModelProvider; env?: Record<string, string | undefined> }): GuiPreflight {
  const decision = decideSite(req.url, siteRules(loadSchoolSites(req.workspaceRoot)));
  if (!decision.ok) return { ok: false, error: decision.error, message: decision.message };
  if (!req.provider.available()) {
    return { ok: false, error: 'gui_model_required', message: 'GUI 模式需要一个真实可用模型（当前模型不可用：' + req.provider.label + '）' };
  }
  const binary = findBrowser(req.env ?? process.env);
  if (!binary) return { ok: false, error: 'browser_missing', message: '本机未检测到可驱动的浏览器，GUI 模式无法执行' };
  return { ok: true, url: decision.url, site: decision.rule?.label ?? decision.host, binary };
}

export async function runGuiBrowserTask(req: GuiRunRequest): Promise<GuiRunOutcome> {

  const runId = 'g-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  const startedAt = new Date().toISOString();
  const steps: GuiRunStep[] = [];
  const pre = preflightGuiRun(req);
  if (!pre.ok) return pre;
  const browser = await launchBrowser({ profileDir: profileDir(req.workspaceRoot), binary: pre.binary });
  let targetId = '';
  try {
    const target = await openTarget(browser.port, pre.url);
    targetId = target.targetId;
    const session = await connectCdp(target.wsUrl);
    // 白名单随 driver 一起下发：模型在循环里发出的 navigate 也要过同一道站点准入
    const driver = createCdpGuiDriver(session, {
      startGeneration: 1,
      siteRules: siteRules(loadSchoolSites(req.workspaceRoot)),
    });

    let currentStep = 0;
    const outcome = await runGuiLoop({
      goal: req.goal,
      driver,
      budget: req.budget,
      approve: req.approve
        ? async (action: GuiAction): Promise<boolean> => {
            const approvalId = 'ap-' + runId.slice(2) + '-' + Math.random().toString(36).slice(2, 6);
            req.onEvent?.({
              type: 'gui.approval_request',
              step: currentStep,
              approvalId,
              runId,
              action,
              target: action.target ?? action.uid ?? '',
            });
            return req.approve!(action, { approvalId, runId });
          }
        : undefined,
      onEvent: (event) => {
        if (event.type === 'gui.step') {
          currentStep = event.step;
          steps.push({ index: event.step, action: event.action.name, detail: event.digest, status: event.status });
        }
        req.onEvent?.(event);
      },
      decide: async (input) => {
        const chunks: string[] = [];
        const history = input.history.length ? input.history.join('\n') : '（无）';
        for await (const chunk of req.provider.stream({
          capability: 'fast.chat',
          messages: [
            { role: 'system', content: actionPrompt() },
            { role: 'user', content: '目标：' + input.goal + '\n第 ' + input.step + '/' + input.budget + ' 步\n已完成：\n' + history + '\n当前页面快照：\n' + input.observation + '\n\n只输出一个 JSON 动作，不要解释。' },
          ],
          tools: [],
        })) {
          if (chunk.type === 'delta') chunks.push(chunk.text);
          else if (chunk.type === 'done' && chunk.reason === 'error') {
            return { name: 'ask_human', reason: '模型调用失败：' + (chunk.message ?? '未知错误') };
          }
        }
        const text = chunks.join('').trim();
        const parsed = extractActionJson(text);
        if (!parsed) return { name: 'ask_human', reason: '模型未按动作空间输出 JSON：' + text.slice(0, 60) };
        return parsed;
      },
    });

    const shot = await session.send('Page.captureScreenshot', { format: 'png' });
    const data = typeof shot === 'object' && shot !== null ? (shot as { data?: string }).data : undefined;
    const evidence = data
      ? writeBinaryEvidence(req.workspaceRoot, runId, 'gui.png', new Uint8Array(Buffer.from(data, 'base64')))
      : null;

    const report: GuiRunReport = {
      runId, url: pre.url, site: pre.site, goal: req.goal,
      status: outcome.status, steps, history: outcome.history,
      screenshot: evidence ? { file: evidence.file, bytes: evidence.bytes, sha256: evidence.sha256 } : null,
      ...(driver.lastSource ? { observationSource: driver.lastSource } : {}),
      ...(driver.lastReceipt ? { receipt: {
        ok: driver.lastReceipt.ok, code: driver.lastReceipt.code, message: driver.lastReceipt.message,
        checks: driver.lastReceipt.checks as unknown as Record<string, boolean>,
      } } : {}),
      model: req.provider.label, actor: req.actor, startedAt, endedAt: new Date().toISOString(),
      note: outcome.status === 'completed'
        ? '模型逐步决策至目标达成：' + outcome.summary
        : '未达目标即停（' + outcome.status + '）：' + outcome.summary,
    };
    const dir = join(req.workspaceRoot, '.channel', 'gui-runs');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, runId + '.json'), JSON.stringify(report, null, 2), 'utf8');
    appendBrowserAudit(req.workspaceRoot, {
      action: 'browser.gui', outcome: outcome.status === 'completed' ? 'ok' : 'error',
      runId, actor: req.actor, url: pre.url, site: report.site, status: outcome.status, steps: steps.length,
    });
    session.close();
    await closeTarget(browser.port, targetId);
    return { ok: true, report };
  } finally {
    await browser.close();
  }
}