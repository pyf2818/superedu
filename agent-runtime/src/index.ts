/** 运行时装配：把内核 + 工具 + 模型 + 记忆 + 权限组装为一个可直接使用的 Runtime */
import { createEventBus, type EventBus, type Frame } from './core/events.ts';
import { createCheckpointStore } from './core/checkpoint.ts';
import type { RunStateStore } from './core/run-state.ts';
import { createQuestionGate, type IncomingQuestion } from './core/question-gate.ts';
import { createStore } from './memory/store.ts';
import { createMemoryHub } from './memory/kernel.ts';
import { createTaskRunner } from './task-runner.ts';
import type { ApprovalDecision } from './core/types.ts';
import { createApprovalGate } from './policy/approval.ts';
import { buildCatalog, groupCatalog } from './tools/catalog.ts';
import { toolViews } from './tools/view.ts';
import { createToolRegistry } from './tools/registry.ts';
import { explainTools } from './tools/explain.ts';
import { searchWeb } from './tools/search.ts';
import { createModelRouter, type ModelRouter, type ModelState } from './models/router.ts';
import { providerFromEnv } from './models/openai-compat.ts';
import { MODEL_REQUIRED_HINT } from './models/errors.ts';
import type { ModelProvider } from './models/provider.ts';
import type { Runtime, RuntimeOptions, TaskSnapshot } from './runtime-api.ts';
export type { Runtime, RuntimeOptions, TaskSnapshot, ToolInfo } from './runtime-api.ts';

export type { ApprovalDecision, ApprovalRequest, RuntimePlanStep, TaskInput } from './core/types.ts';
export type { AgentEvent } from '../../packages/sdk/src/index.ts';
export { createToolRegistry } from './tools/registry.ts';
export {
  AGENT_PROFILES, AGENT_PLATFORMS, MANDATORY_NOTE, applyProfile, focusToolsOf, isAgentPlatform, missingMandatory, profileNote, profileOf,
  type AgentPlatform, type AgentProfile,
} from './tools/profiles.ts';
// Claude Code 工具协议层（42 个工具）；默认不注入模型可见列表，SUPEREDU_CC_TOOLS=1 时并入注册表
export * from './protocol/index.ts';
export type { ProtocolContext, ProtocolDeps, Tool as CcTool } from './protocol/types.ts';
export { createModelRouter, type ModelRouter, type ModelState } from './models/router.ts';
export { AgentModelError, MODEL_REQUIRED_HINT, type ModelErrorCode } from './models/errors.ts';
export { planWithModel } from './core/planner-model.ts';
export { detectIntent, knownIntents } from './core/intent.ts';
export { bridgePiLoop, asPiTools, asPiStreamFn, toModelMessages, toolBriefs, scopeHint, GUI_TOOL_NAMES } from './core/pi-adapter.ts';
export { runPiLoop, runPiLoopContinue } from './core/pi-loop.ts';
export { runGuiLoop, type GuiDriver, type GuiOutcome, type GuiEvent, type GuiLoopOptions } from './core/gui-loop.ts';
export { GUI_ACTIONS, actionPrompt, validateAction, actionSignature, specOf, type GuiAction } from './tools/gui/action-space.ts';
export { createCdpGuiDriver, type CdpLike } from './tools/gui/cdp-driver.ts';
export { runGuiBrowserTask, preflightGuiRun, extractActionJson, type GuiPreflight, type GuiRunReport, type GuiRunOutcome, type GuiRunEvent } from './tools/gui/run-gui.ts';
export { createGuiApprovalBroker, type GuiApproval, type GuiApprovalBroker } from './tools/gui/approvals.ts';
export { buildSnapshot, collectSnapshot, resolveUid, SENSITIVE_FIELD, type Snapshot, type SnapshotEntry } from './tools/browser/snapshot.ts';
export { runPiTask, type PiKernelDeps, type PiKernelOutcome } from './core/kernel-pi.ts';
export type { PiEvent, PiMessage, PiLoopConfig, PiTool, PiToolResult } from './core/pi-types.ts';
export { whitelist as computerWhitelist, riskOf as computerRiskOf } from './tools/computer/guard.ts';
export { buildPlan as buildComputerPlan, type DemoPlan, type PlanStep } from './tools/computer/plan.ts';
export { bindKnowledgeSource, searchKnowledge, type KnowledgeSource } from './tools/kb.ts';
export { probeBrowser, findBrowser } from './tools/browser/cdp.ts';
export { decideSite, siteRules, redlines, BUILTIN_SITES } from './tools/browser/policy.ts';
export { buildFillPlan, confirmPlan, planHashOf } from './tools/browser/plan.ts';
export { runBrowserTask, type RunRequest, type RunOutcome } from './tools/browser/run.ts';
export {
  channelDir, evidenceDir, evidencePath, listRuns, loadSchoolSites, profileDir,
  readPlan, readRun, savePlan, saveSchoolSites,
} from './tools/browser/store.ts';
export { addSource, buildTimelineMarkdown, collect as collectCompetition } from './tools/competition/collect.ts';
export { compDir, readState as readCompetitionState, sortNodes as sortTimelineNodes } from './tools/competition/store.ts';
export { SUBAGENTS, agentForKind, assignmentOf, dispatchTeam, teamView, teamWanted, type SubagentSpec, type TeamAssignment } from './core/subagents.ts';
export { extractNodes, parseDate, splitSentences } from './tools/competition/extract.ts';
export type { Attachment, RawSource, TimelineNode } from './tools/competition/extract.ts';

export function createRuntime(opts: RuntimeOptions): Runtime {
  const env = opts.env ?? (process.env as Record<string, string | undefined>);
  const configured = opts.providers ?? [providerFromEnv(env)].filter((p): p is ModelProvider => Boolean(p));
  const router: ModelRouter = createModelRouter(configured);
  const events: EventBus = createEventBus();
  // 问答闸门：模型用 AskUserQuestion 向用户提问时在这里挂起，等界面回填答案
  const questions = createQuestionGate((taskId, batchId, list) => {
    events.emit(taskId, { type: 'question.required', taskId, approvalId: batchId, questions: list });
    events.emit(taskId, { type: 'task.paused', taskId, reason: 'awaiting_answer' });
  });
  // 协议工具的交互通道：AskUserQuestion 靠它把问题递到当前任务上；WebSearch 靠它真的有检索通道
  const tools = createToolRegistry(explainTools, {
    ask: (list: IncomingQuestion[], taskId?: string) => (taskId ? questions.ask(taskId, list) : Promise.resolve({})),
    search: async ({ query, allowed, blocked, limit }) => {
      const term = [query, ...(allowed ?? []).map((d) => 'site:' + d)].join(' ');
      const res = await searchWeb(term);
      if (!res.ok) throw new Error(res.error);
      return res.hits
        .filter((hit) => !(blocked ?? []).some((d) => hit.host.endsWith(d)))
        .slice(0, limit)
        .map((hit) => ({ title: hit.title, url: hit.url }));
    },
  });
  const stateRoot = opts.stateRoot ?? opts.workspaceRoot;
  const checkpoints = createCheckpointStore(stateRoot + '/.tasks');
  const store = createStore(stateRoot + '/.data');
  const memoryHub = createMemoryHub(stateRoot + '/.data');
  const tasks = new Map<string, TaskSnapshot>();
  const cancelled = new Set<string>();
  // 运行状态表：每个 Runtime 各自一份（游客沙箱与正式运行时互不可见），支撑「同一任务内继续追问」
  const runs: RunStateStore = new Map();

  const gate = createApprovalGate((req) => {
    const snapshot = tasks.get(req.taskId);
    if (!snapshot) return;
    snapshot.approval = req;
    snapshot.status = 'awaiting_approval';
    snapshot.updatedAt = Date.now();
    // 协议一致性：确认请求必须进事件流，否则只订阅 SSE 的客户端会一直空等（快照轮询不再是唯一途径）
    events.emit(req.taskId, {
      type: 'approval.required',
      taskId: req.taskId,
      approvalId: req.approvalId,
      level: req.level,
      action: req.action,
      preview: req.preview,
      options: req.options,
    });
    events.emit(req.taskId, { type: 'task.paused', taskId: req.taskId, reason: 'awaiting_approval' });
  }, (req) => {
    // 审批超时：按拒绝收尾，界面上的待审卡片要摘掉，任务不能永远停在 awaiting_approval
    const snapshot = tasks.get(req.taskId);
    if (snapshot) {
      snapshot.approval = undefined;
      if (snapshot.status === 'awaiting_approval') snapshot.status = 'running';
      snapshot.updatedAt = Date.now();
    }
    events.emit(req.taskId, { type: 'task.resumed', taskId: req.taskId, reason: 'approval.timeout' });
  });

  // 任务生命周期（提交 / 续跑）单独一个模块，装配层只管接线
  const runner = createTaskRunner({
    router, events, checkpoints, tools, gate, tasks, cancelled, runs,
    stateRoot, workspaceRoot: opts.workspaceRoot, store, memoryHub,
  });

  function subscribe(taskId: string, listener: (frame: Frame) => void, sinceSeq = 0): () => void {
    const snapshot = tasks.get(taskId);
    if (snapshot) snapshot.updatedAt = Date.now();
    return events.subscribe(taskId, listener, sinceSeq);
  }

  function approve(taskId: string, approvalId: string, decision: ApprovalDecision): boolean {
    // 审批号必须落在本任务上：别的任务的审批号在这里批不动（gate 内会校验归属）
    const ok = gate.decide(taskId, approvalId, decision);
    if (ok) {
      // 只有真的批到了才清状态：否则界面上的待审卡片会消失，而内核还在等
      const snapshot = tasks.get(taskId);
      if (snapshot) {
        snapshot.approval = undefined;
        if (snapshot.status === 'awaiting_approval') snapshot.status = 'running';
      }
      events.emit(taskId, { type: 'task.resumed', taskId, reason: 'decision:' + decision });
    }
    store.append('approvals', { taskId, approvalId, decision, ok });
    return ok;
  }

  /** 中断的任务快照：服务重启后从检查点还原出来的「没干完的活」 */
  function interruptedSnapshots(): TaskSnapshot[] {
    return runner.resumable().map((cp) => ({
      id: cp.taskId,
      ownerId: cp.input.user.id,
      platform: cp.input.platform,
      intent: cp.input.intent,
      prompt: cp.input.prompt,
      // 中断的任务挂成「已中断」：界面据此提示可以继续，而不是假装还在跑
      status: 'interrupted',
      plan: cp.steps,
      artifacts: cp.artifacts ?? [],
      revisions: [],
      model: router.label(),
      updatedAt: cp.updatedAt,
    }));
  }

  return {
    submit: runner.submit,
    continue: runner.continueRun,
    answerQuestion: (questionId: string, answer: string) => {
      const taskId = questions.answer(questionId, answer);
      if (!taskId) return false;
      // 放行信号也要进事件流：前端据此把「等待回答」状态改回来
      events.emit(taskId, { type: 'task.resumed', taskId, reason: 'question.answered' });
      return true;
    },
    subscribe,
    approve,
    resume: (taskId) => runner.resumeRun(taskId),
    resumable: () => interruptedSnapshots(),
    get: (taskId) => tasks.get(taskId) ?? interruptedSnapshots().find((s) => s.id === taskId),
    list: () => [...tasks.values(), ...interruptedSnapshots()].sort((a, b) => b.updatedAt - a.updatedAt),
    cancel(taskId) {
      cancelled.add(taskId);
      return true;
    },
    forget(taskId) {
      if (!taskId) return false;
      const known = tasks.has(taskId) || Boolean(checkpoints.load(taskId));
      // 先置取消位：循环在下一步就会停，否则删完它还在往刚清掉的事件流里写帧
      cancelled.add(taskId);
      tasks.delete(taskId);
      runs.delete(taskId);
      events.drop(taskId);
      checkpoints.remove(taskId);
      // 落盘帧/提交记录/审批记录/记忆告警一并抹掉，重启后不再被回放或审计捞回
      store.purge([taskId]);
      return known;
    },
    log: (taskId) => events.log(taskId),
    tools: (platform) => toolViews(tools.specs(platform)),
    catalog: (platform) => buildCatalog(tools.specs(platform)),
    catalogGroups: (platform) => groupCatalog(buildCatalog(tools.specs(platform))),
    pickModel: (capability) => router.pick(capability),
    memory: (userId) => memoryHub.forUser(userId),
    memoryHub,
    models: () => router.list(),
    modelState: (): ModelState => ({
      ready: router.ready(),
      label: router.label(),
      hint: router.ready() ? '' : MODEL_REQUIRED_HINT,
      providers: router.list(),
    }),
    workspaceRoot: opts.workspaceRoot,
  };
}
export * from './office-reexports.ts';