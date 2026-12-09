/** 运行时装配：把内核 + 工具 + 模型 + 记忆 + 权限组装为一个可直接使用的 Runtime */
import type { ArtifactRef, Platform, TaskStatus } from '../../packages/sdk/src/index.ts';
import { createEventBus, type EventBus, type Frame } from './core/events.ts';
import { createCheckpointStore } from './core/checkpoint.ts';
import { runTask } from './core/loop.ts';
import type { ApprovalDecision, ApprovalRequest, RuntimePlanStep, TaskInput } from './core/types.ts';
import { readProjectMemory } from './memory/files.ts';
import { createStore } from './memory/store.ts';
import { createApprovalGate } from './policy/approval.ts';
import { createSandbox } from './policy/sandbox.ts';
import { buildCatalog, groupCatalog, toCapability, type Capability } from './tools/catalog.ts';
import { createToolRegistry } from './tools/registry.ts';
import { explainTools } from './tools/explain.ts';
import { createModelRouter, type ModelRouter } from './models/router.ts';
import { providerFromEnv } from './models/openai-compat.ts';
import type { ModelProvider, ProviderInfo } from './models/provider.ts';

export type { ApprovalDecision, ApprovalRequest, RuntimePlanStep, TaskInput } from './core/types.ts';
export type { AgentEvent } from '../../packages/sdk/src/index.ts';
export { createToolRegistry } from './tools/registry.ts';
export { bridgePiLoop, asPiTools, asPiStreamFn, toModelMessages, toolBriefs, scopeHint, GUI_TOOL_NAMES } from './core/pi-adapter.ts';
export { runPiLoop, runPiLoopContinue } from './core/pi-loop.ts';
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
export { extractNodes, parseDate, splitSentences } from './tools/competition/extract.ts';
export type { Attachment, RawSource, TimelineNode } from './tools/competition/extract.ts';

export interface RuntimeOptions {
  workspaceRoot: string;
  providers?: ModelProvider[];
  env?: Record<string, string | undefined>;
}

export interface ToolInfo { name: string; description: string; risk: string; parameters: Record<string, unknown>; group?: string; label?: string; reason?: string; needsApproval?: boolean; producesArtifact?: boolean }

export interface TaskSnapshot {
  id: string;
  platform: Platform;
  intent: string;
  prompt: string;
  status: TaskStatus;
  plan: RuntimePlanStep[];
  artifacts: ArtifactRef[];
  approval?: ApprovalRequest & { taskId: string };
  summary?: string;
  revisions: string[];
  model: string;
  updatedAt: number;
}

export interface Runtime {
  submit(input: TaskInput): { taskId: string };
  get(taskId: string): TaskSnapshot | undefined;
  list(): TaskSnapshot[];
  cancel(taskId: string): boolean;
  approve(taskId: string, approvalId: string, decision: ApprovalDecision): boolean;
  subscribe(taskId: string, listener: (frame: Frame) => void, sinceSeq?: number): () => void;
  log(taskId: string): Frame[];
  tools(): ToolInfo[];
  catalog(): Capability[];
  catalogGroups(): Array<{ group: string; label: string; items: Capability[] }>;
  models(): ProviderInfo[];
  modelLabel(): string;
  workspaceRoot: string;
}

let counter = 0;

export function createRuntime(opts: RuntimeOptions): Runtime {
  const env = opts.env ?? (process.env as Record<string, string | undefined>);
  const configured = opts.providers ?? [providerFromEnv(env)].filter((p): p is ModelProvider => Boolean(p));
  const router: ModelRouter = createModelRouter(configured);
  const tools = createToolRegistry(explainTools);
  const events: EventBus = createEventBus();
  const checkpoints = createCheckpointStore(opts.workspaceRoot + '/.tasks');
  const store = createStore(opts.workspaceRoot + '/.data');
  const memory = readProjectMemory(opts.workspaceRoot);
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
    const model = router.pick('reasoning.long');
    const snapshot: TaskSnapshot = {
      id: taskId,
      platform: input.platform,
      intent: input.intent,
      prompt: input.prompt,
      status: 'created',
      plan: [],
      artifacts: [],
      revisions: [],
      model: model.label,
      updatedAt: Date.now(),
    };
    tasks.set(taskId, snapshot);
    store.append('tasks', { taskId, event: 'submitted', input });
    // 事件帧落盘：内存日志随进程消失，落盘后「任务回放」在服务重启后依然可用（也是审计的原始素材）
    const keepFrames = events.subscribe(taskId, (frame) => {
      store.append('frames', { taskId, seq: frame.seq, at: Date.now(), event: frame.event });
    });
    void keepFrames; // 订阅常驻：任务结束后不解除，回放/审计要用
    const sandbox = createSandbox(opts.workspaceRoot, input.sandbox);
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
    tools: () =>
      tools.specs().map((t) => {
        const capability = toCapability(t);
        return {
          name: t.name,
          description: t.description,
          risk: capability.risk,
          parameters: capability.parameters,
          group: capability.group,
          label: capability.label,
          reason: capability.reason,
          needsApproval: capability.needsApproval,
          producesArtifact: capability.producesArtifact,
        };
      }),
    catalog: () => buildCatalog(tools.specs()),
    catalogGroups: () => groupCatalog(buildCatalog(tools.specs())),
    models: () => router.list(),
    modelLabel: () => router.pick('reasoning.long').label,
    workspaceRoot: opts.workspaceRoot,
  };
}
export { convertText, detectKind, exportableFormats, extractFromBytes, OFFICE_FORMATS, type OfficeFormat, type SourceKind } from './tools/office/convert.ts';
export { buildDocx, readDocx } from './tools/office/docx.ts';
export { buildXlsx, readXlsx } from './tools/office/xlsx.ts';
export { buildPptx, readPptx, outlineToSlides } from './tools/office/pptx.ts';
export { markdownToHtml } from './tools/office/html.ts';export { readPdfText } from './tools/office/pdf-text.ts';