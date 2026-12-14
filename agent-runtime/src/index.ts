/** 运行时装配：把内核 + 工具 + 模型 + 记忆 + 权限组装为一个可直接使用的 Runtime */
import { createEventBus, type EventBus, type Frame } from './core/events.ts';
import { createCheckpointStore } from './core/checkpoint.ts';
import { runTask } from './core/loop.ts';
import type { ApprovalDecision, TaskInput } from './core/types.ts';
import { createStore } from './memory/store.ts';
import { createMemoryHub } from './memory/kernel.ts';
import { createApprovalGate } from './policy/approval.ts';
import { createSandbox } from './policy/sandbox.ts';
import { buildCatalog, groupCatalog } from './tools/catalog.ts';
import { toolViews } from './tools/view.ts';
import { createToolRegistry } from './tools/registry.ts';
import { explainTools } from './tools/explain.ts';
import { createModelRouter, type ModelRouter, type ModelState } from './models/router.ts';
import { applyPlanEvent } from './core/snapshot-view.ts';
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
export { bindKnowledgeSource, type KnowledgeSource } from './tools/kb.ts';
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

let counter = 0;

export function createRuntime(opts: RuntimeOptions): Runtime {
  const env = opts.env ?? (process.env as Record<string, string | undefined>);
  const configured = opts.providers ?? [providerFromEnv(env)].filter((p): p is ModelProvider => Boolean(p));
  const router: ModelRouter = createModelRouter(configured);
  const tools = createToolRegistry(explainTools);
  const events: EventBus = createEventBus();
  const stateRoot = opts.stateRoot ?? opts.workspaceRoot;
  const checkpoints = createCheckpointStore(stateRoot + '/.tasks');
  const store = createStore(stateRoot + '/.data');
  const memoryHub = createMemoryHub(stateRoot + '/.data');
  const tasks = new Map<string, TaskSnapshot>();
  const cancelled = new Set<string>();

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
  });

  function submit(input: TaskInput): { taskId: string } {
    counter += 1;
    const taskId = 't-' + Date.now().toString(36) + '-' + counter;
    const model = router.label();
    const snapshot: TaskSnapshot = {
      id: taskId,
      platform: input.platform,
      intent: input.intent,
      prompt: input.prompt,
      status: 'created',
      plan: [],
      artifacts: [],
      revisions: [],
      model: model,
      updatedAt: Date.now(),
    };
    tasks.set(taskId, snapshot);
    store.append('tasks', { taskId, event: 'submitted', input });
    // 事件帧落盘：内存日志随进程消失，落盘后「任务回放」在服务重启后依然可用（也是审计的原始素材）
    const keepFrames = events.subscribe(taskId, (frame) => {
      store.append('frames', { taskId, seq: frame.seq, at: Date.now(), event: frame.event });
      applyPlanEvent(snapshot, frame.event);
    });
    void keepFrames; // 订阅常驻：任务结束后不解除，回放/审计要用
    const sandbox = createSandbox(opts.workspaceRoot, input.sandbox, opts.stateRoot);
    // 记忆注入：项目记忆（文件事实） + 该用户长期记忆命中 + 同类任务经验；每次任务现算，不缓存陈旧提示
    const memory = memoryHub.compose(input.user.id, input.prompt, stateRoot);
    void runTask({
      taskId,
      input,
      events,
      checkpoints,
      tools,
      gate,
      router,
      sandbox,
      memory,
      isCancelled: () => cancelled.has(taskId),
      onStatus: (status, artifacts) => {
        snapshot.status = status;
        if (artifacts) snapshot.artifacts = artifacts;
        snapshot.updatedAt = Date.now();
        store.append('tasks', { taskId, event: 'status', status });
      },
    })
      .then((outcome) => {
        snapshot.summary = outcome.summary;
        snapshot.revisions = outcome.revisions;
        snapshot.artifacts = outcome.artifacts;
        snapshot.approval = undefined;
        // 经验沉淀：两次以上同类任务才形成建议（见 memory/kernel.ts）
        memoryHub.reflect({
          platform: input.platform,
          intent: input.intent,
          prompt: input.prompt,
          ok: outcome.status === 'completed',
          summary: outcome.summary,
          revisions: outcome.revisions,
        }, input.user.id, (message) => store.append('memory', { taskId, error: message }));
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        snapshot.status = 'failed';
        snapshot.summary = message;
        events.emit(taskId, { type: 'task.failed', taskId, code: 'runtime_error', message, retriable: true });
      });
    return { taskId };
  }

  function subscribe(taskId: string, listener: (frame: Frame) => void, sinceSeq = 0): () => void {
    const snapshot = tasks.get(taskId);
    if (snapshot) snapshot.updatedAt = Date.now();
    return events.subscribe(taskId, listener, sinceSeq);
  }

  function approve(taskId: string, approvalId: string, decision: ApprovalDecision): boolean {
    const ok = gate.decide(approvalId, decision);
    const snapshot = tasks.get(taskId);
    if (snapshot) {
      snapshot.approval = undefined;
      if (snapshot.status === 'awaiting_approval') snapshot.status = 'running';
    }
    if (ok) {
      events.emit(taskId, { type: 'task.resumed', taskId, reason: 'decision:' + decision });
    }
    store.append('approvals', { taskId, approvalId, decision, ok });
    return ok;
  }

  return {
    submit,
    subscribe,
    approve,
    get: (taskId) => tasks.get(taskId),
    list: () => [...tasks.values()].sort((a, b) => b.updatedAt - a.updatedAt),
    cancel(taskId) {
      cancelled.add(taskId);
      return true;
    },
    log: (taskId) => events.log(taskId),
    tools: (platform) => toolViews(tools.specs(platform)),
    catalog: (platform) => buildCatalog(tools.specs(platform)),
    catalogGroups: (platform) => groupCatalog(buildCatalog(tools.specs(platform))),
    pickModel: (capability) => router.pick(capability),
    memory: (userId) => memoryHub.forUser(userId),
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