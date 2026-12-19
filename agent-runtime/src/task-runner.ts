/**
 * 任务生命周期：提交一个任务、在同一个任务里继续追问。
 * 从 index.ts 拆出来是为了让装配文件保持轻——这里只管「任务怎么跑起来」。
 */
import type { SandboxMode } from '../../packages/sdk/src/index.ts';
import { continueTask, resumeTask, runTask, type LoopDeps } from './core/loop.ts';
import { resumable as resumableCheckpoint } from './core/resume.ts';
import type { Checkpoint } from './core/checkpoint.ts';
import type { RunStateStore } from './core/run-state.ts';
import type { EventBus } from './core/events.ts';
import type { CheckpointStore } from './core/checkpoint.ts';
import type { ApprovalGate } from './policy/approval.ts';
import { createSandbox, type Sandbox } from './policy/sandbox.ts';
import type { ToolRegistry } from './tools/registry.ts';
import type { ModelRouter } from './models/router.ts';
import type { TaskInput } from './core/types.ts';
import { applyPlanEvent } from './core/snapshot-view.ts';
import type { TaskSnapshot } from './runtime-api.ts';
import { createStore } from './memory/store.ts';
import { createMemoryHub } from './memory/kernel.ts';
import { loadExperts } from './memory/experts.ts';

export interface TaskRunnerDeps {
  router: ModelRouter;
  events: EventBus;
  checkpoints: CheckpointStore;
  tools: ToolRegistry;
  gate: ApprovalGate;
  tasks: Map<string, TaskSnapshot>;
  cancelled: Set<string>;
  runs: RunStateStore;
  stateRoot: string;
  workspaceRoot: string;
  /** 落盘存储与记忆中枢：由装配层创建并传入，避免出现两份实例写同一个文件 */
  store: ReturnType<typeof createStore>;
  memoryHub: ReturnType<typeof createMemoryHub>;
}

export interface TaskRunner {
  submit(input: TaskInput): { taskId: string };
  /** 同一任务内继续追问：接着既有计划、历史与产物往下跑，同一条事件流 */
  continueRun(taskId: string, prompt: string): { ok: boolean; error?: string };
  /** 从落盘检查点恢复长任务：服务重启后接着上次的游标往下跑 */
  resumeRun(taskId: string): { ok: boolean; error?: string };
  /** 列出可恢复的任务（检查点里还有活没干完的） */
  resumable(): Checkpoint[];
}

/** 从检查点还原一条任务快照：重启后这条任务仍然「存在」，只是等着继续 */
export function snapshotFromCheckpoint(taskId: string, checkpoint: Checkpoint, modelLabel: string): TaskSnapshot {
  return {
    id: taskId,
    ownerId: checkpoint.input.user.id,
    platform: checkpoint.input.platform,
    intent: checkpoint.input.intent,
    prompt: checkpoint.input.prompt,
    status: 'interrupted',
    plan: checkpoint.steps,
    artifacts: checkpoint.artifacts ?? [],
    revisions: [],
    model: modelLabel,
    updatedAt: checkpoint.updatedAt,
  };
}

export function createTaskRunner(deps: TaskRunnerDeps): TaskRunner {
  const { router, events, checkpoints, tools, gate, tasks, cancelled, runs, stateRoot, workspaceRoot, store, memoryHub } = deps;
  let counter = 0;

  /** 组装一次运行的依赖：提交与续跑共用同一份，保证两条路径能力一致 */
  function depsFor(taskId: string, input: TaskInput, sandbox: Sandbox, memory: string): LoopDeps {
    const snapshot = tasks.get(taskId);
    return {
      taskId,
      input,
      events,
      checkpoints,
      tools,
      gate,
      router,
      sandbox,
      memory,
      experts: expertsFor(input),
      isCancelled: () => cancelled.has(taskId),
      onStatus: (status, artifacts) => {
        if (!snapshot) return;
        snapshot.status = status;
        if (artifacts) snapshot.artifacts = artifacts;
        snapshot.updatedAt = Date.now();
        store.append('tasks', { taskId, event: 'status', status });
      },
    };
  }

  function sandboxFor(mode: SandboxMode): Sandbox {
    return createSandbox(workspaceRoot, mode, stateRoot);
  }

  /** 用户自定义专家：按提交人读取（小文件直读，保存后立刻生效） */
  function expertsFor(input: TaskInput): ReturnType<typeof loadExperts> {
    return loadExperts(stateRoot, input.user?.id ?? 'guest');
  }

  function submit(input: TaskInput): { taskId: string } {
    counter += 1;
    const taskId = 't-' + Date.now().toString(36) + '-' + counter;
    const snapshot: TaskSnapshot = {
      id: taskId,
      ownerId: input.user.id,
      platform: input.platform,
      intent: input.intent,
      prompt: input.prompt,
      status: 'created',
      plan: [],
      artifacts: [],
      revisions: [],
      model: router.label(),
      updatedAt: Date.now(),
    };
    tasks.set(taskId, snapshot);
    store.append('tasks', { taskId, event: 'submitted', input });
    // 事件帧落盘：内存日志随进程消失，落盘后「任务回放」在服务重启后依然可用（也是审计的原始素材）
    // token 增量是帧里最密的一段（一个 token 一帧），逐帧同步写盘会把事件循环拖住：
    // 这里先攒成一段，遇到非 token 帧或任务收尾时合并落一帧，回放出来的正文完全一致。
    let pendingTokens = '';
    let pendingSeq = 0;
    const flushTokens = (): void => {
      if (!pendingTokens) return;
      store.append('frames', { taskId, seq: pendingSeq, at: Date.now(), event: { type: 'token', taskId, delta: pendingTokens } });
      pendingTokens = '';
      pendingSeq = 0;
    };
    const keepFrames = events.subscribe(taskId, (frame) => {
      const event = frame.event as { type?: string; delta?: unknown };
      if (event?.type === 'token') {
        if (!pendingSeq) pendingSeq = frame.seq;
        pendingTokens += typeof event.delta === 'string' ? event.delta : '';
        applyPlanEvent(snapshot, frame.event);
        return;
      }
      flushTokens();
      store.append('frames', { taskId, seq: frame.seq, at: Date.now(), event: frame.event });
      applyPlanEvent(snapshot, frame.event);
      if (event?.type === 'task.completed' || event?.type === 'task.failed') flushTokens();
    });
    void keepFrames; // 订阅常驻：任务结束后不解除，回放/审计要用
    // 记忆注入：项目记忆（文件事实） + 该用户长期记忆命中 + 同类任务经验；每次任务现算，不缓存陈旧提示
    const memory = memoryHub.compose(input.user.id, input.prompt, stateRoot, input.platform);
    void runTask(depsFor(taskId, input, sandboxFor(input.sandbox), memory), runs)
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

  function continueRun(taskId: string, prompt: string): { ok: boolean; error?: string } {
    const snapshot = tasks.get(taskId);
    if (!snapshot) return { ok: false, error: 'not_found' };
    // 终止 ≠ 永久禁止续跑：用户点「继续接上上下文窗口完成任务」时要能接着跑。
    // 取消只是打断当前执行（cancelled 在 cancel 时置位），续跑即解除取消标记。
    cancelled.delete(taskId);
    const state = runs.get(taskId);
    if (!state) return { ok: false, error: 'no_state' };
    const text = prompt.trim();
    if (!text) return { ok: false, error: 'empty_prompt' };
    // 记忆按本轮追问重算：项目事实变了就该重新注入，不缓存陈旧提示
    const memory = memoryHub.compose(state.input.user.id, text, stateRoot, state.input.platform);
    void continueTask(depsFor(taskId, state.input, state.sandbox, memory), runs, text)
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
    return { ok: true };
  }

  /**
   * 断点恢复：检查点里还有没跑完的步骤时，接着上次的游标往下跑。
   * 找不到检查点就是 not_found；已经收尾的任务不恢复（没有活可干）。
   */
  function resumeRun(taskId: string): { ok: boolean; error?: string } {
    // 终止后仍可断点恢复：取消只是打断执行，检查点里还有活就接着跑
    cancelled.delete(taskId);
    const checkpoint = checkpoints.load(taskId);
    if (!checkpoint) return { ok: false, error: 'not_found' };
    if (!resumableCheckpoint(checkpoint)) return { ok: false, error: 'already_finished' };
    // 恢复的任务必须有自己的快照：否则跑完之后这条任务会从列表里消失
    const snapshot = tasks.get(taskId) ?? snapshotFromCheckpoint(taskId, checkpoint, router.label());
    if (!tasks.has(taskId)) tasks.set(taskId, snapshot);
    snapshot.status = 'running';
    snapshot.plan = checkpoint.steps;
    snapshot.artifacts = checkpoint.artifacts ?? [];
    snapshot.updatedAt = Date.now();
    const sandbox = sandboxFor(checkpoint.input.sandbox);
    void resumeTask(depsFor(taskId, checkpoint.input, sandbox, ''), runs, checkpoint)
      .then((outcome) => {
        if (!snapshot) return;
        snapshot.summary = outcome.summary;
        snapshot.revisions = outcome.revisions;
        snapshot.artifacts = outcome.artifacts;
        snapshot.approval = undefined;
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        if (snapshot) {
          snapshot.status = 'failed';
          snapshot.summary = message;
        }
        events.emit(taskId, { type: 'task.failed', taskId, code: 'runtime_error', message, retriable: true });
      });
    return { ok: true };
  }

  /** 可恢复的任务：检查点里还有没跑完的步骤 */
  function resumable(): Checkpoint[] {
    return checkpoints.list().filter((cp) => resumableCheckpoint(cp));
  }

  return { submit, continueRun, resumeRun, resumable };
}
