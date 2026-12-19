/**
 * 一轮轮问答的切片、事件流折叠与本地缓存：对话正文的真相在服务端（见 history.ts），
 * 这里只管「怎么把流式事件折成界面状态」和「刷新后接着看」这两件本机的事。
 * 教师端与学生端的任务状态机原本是两份逐字相同的副本，收在这里就不再各改各的。
 */
import type { AgentEvent, ArtifactRef, Citation, PlanStep, RiskLevel, TaskStatus } from '@superedu/sdk';
import { appendTurn } from './history.ts';
import type { ConversationTurn } from './history.ts';

export interface ApprovalView { approvalId: string; level: RiskLevel; action: string; preview: string }

/** 折叠事件流需要的最小状态面：两端的 AgentTaskState 都结构兼容 */
export interface FoldState {
  status: TaskStatus;
  plan: PlanStep[];
  events: AgentEvent[];
  artifacts: ArtifactRef[];
  output: string;
  citations: Citation[];
  approval: ApprovalView | null;
  summary: string;
  error: string;
}

/** token 攒批：逐 token 写响应式字符串会让投影与渲染每帧全跑一遍，80ms 合一段，观感仍是流式 */
const TOKEN_FLUSH_MS = 80;

/**
 * 把 SSE 事件流折叠成界面状态：视图不再自己拼事件。
 * onCompleted 在任务收尾时回调一次（沉淀经验、把答句写进对话记录）。
 */
export function createRunFolder(state: FoldState, onCompleted: (summary: string) => void): { apply: (event: AgentEvent) => void; flush: () => void } {
  let tokenBuf = '';
  let tokenTimer: ReturnType<typeof setTimeout> | undefined;
  const flush = (): void => {
    if (tokenTimer !== undefined) { clearTimeout(tokenTimer); tokenTimer = undefined; }
    if (tokenBuf) { state.output += tokenBuf; tokenBuf = ''; }
  };
  const upsert = (artifact: ArtifactRef): void => {
    const index = state.artifacts.findIndex((item) => item.id === artifact.id);
    if (index >= 0) state.artifacts.splice(index, 1, artifact);
    else state.artifacts.push(artifact);
  };
  function apply(event: AgentEvent): void {
    // token 只累进 output：不进 events，避免每 token 触发全量投影／深监听遍历／历史重放
    if (event.type === 'token') {
      tokenBuf += event.delta;
      if (tokenTimer === undefined) tokenTimer = setTimeout(flush, TOKEN_FLUSH_MS);
      return;
    }
    // 非 token 帧先把攒下的正文落下，保证正文与事件顺序一致
    flush();
    state.events.push(event);
    if (event.type === 'task.started') { state.plan = event.plan; state.status = 'running'; return; }
    if (event.type === 'plan.updated') { state.plan = event.steps; return; }
    if (event.type === 'citation') { state.citations = event.sources; return; }
    if (event.type === 'artifact.created' || event.type === 'artifact.updated') { upsert(event.artifact); return; }
    if (event.type === 'approval.required') {
      state.approval = { approvalId: event.approvalId, level: event.level, action: event.action, preview: event.preview };
      state.status = 'awaiting_approval';
      return;
    }
    if (event.type === 'task.resumed') {
      // 审批已处理（通过／超时）：清掉审批卡，回到运行中
      state.approval = null;
      if (state.status === 'awaiting_approval' || state.status === 'paused') state.status = 'running';
      return;
    }
    if (event.type === 'task.paused') { state.status = 'paused'; return; }
    if (event.type === 'task.completed') {
      // needs_revision 也是收尾：事件里带真实终态，界面立刻结束而不是拖着「执行中」
      state.status = event.status ?? 'completed';
      state.summary = event.summary;
      state.approval = null;
      event.artifacts.forEach(upsert);
      onCompleted(event.summary);
      return;
    }
    if (event.type === 'task.failed') {
      state.status = 'failed';
      state.error = event.message;
      state.approval = null;
    }
  }
  return { apply, flush };
}

/** 一轮对话：记下起点，渲染时按轮次切开正文与事件（同一任务里连续追问时用） */
export interface AgentTurn { prompt: string; startOutput: number; startEvent: number }

/**
 * 入档与任务控制的共用实现：两端原本是逐字相同的两份副本。
 * 问句由界面写、答句在收尾时补（服务端按「角色 + 任务号」去重，写两遍也只留一条）；
 * 审批与取消都是「有任务才动、失败只记错误不炸界面」。两端的 api-client 不同，动作函数由各自注入。
 */
export function createRunControls<D>(deps: {
  state: { conversationId: string; taskId: string; summary: string; approval: ApprovalView | null; status: TaskStatus; error: string };
  /** 本轮答句正文（调用方负责先把攒着的 token 落进正文） */
  answer: () => string;
  decideApproval: (taskId: string, approvalId: string, decision: D) => Promise<unknown>;
  cancelTask: (taskId: string) => Promise<unknown>;
}): {
  recordTurn: (role: 'user' | 'assistant', content: string) => void;
  recordAnswer: () => void;
  decide: (decision: D) => Promise<void>;
  cancel: () => Promise<void>;
} {
  const { state } = deps;
  // 本轮标识：问句落档时生成，答句沿用同一个（服务端也按它去重）。
  // 续跑沿用旧任务号，只按任务号去重会把后续追问吞掉，所以每轮另发一个标识。
  let roundId = '';
  const newRoundId = (): string => {
    const c = globalThis.crypto;
    return c?.randomUUID ? c.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
  };
  const recordTurn = (role: 'user' | 'assistant', content: string): void => {
    if (!state.conversationId || !content.trim()) return;
    if (role === 'user') roundId = newRoundId();
    void appendTurn(state.conversationId, { role, content, taskId: state.taskId, ...(roundId ? { roundId } : {}) });
  };
  return {
    recordTurn,
    recordAnswer: () => recordTurn('assistant', deps.answer() || state.summary),
    async decide(decision) {
      const current = state.approval;
      if (!current || !state.taskId) return;
      try {
        await deps.decideApproval(state.taskId, current.approvalId, decision);
        state.approval = null;
        state.status = 'running';
      } catch (err) {
        state.error = '审批提交失败：' + (err instanceof Error ? err.message : String(err));
      }
    },
    async cancel() {
      if (!state.taskId) return;
      try { await deps.cancelTask(state.taskId); } catch { /* 取消失败不阻塞界面 */ }
    },
  };
}

/** 追问的结局：ok 继续跑；network 请求中断（任务可能还在跑）；gone 任务已不存在且续不上；error 真失败 */
export type FollowUpResult =
  | { kind: 'ok' }
  | { kind: 'network' }
  | { kind: 'gone'; message: string }
  | { kind: 'error'; message: string };

function errorStatus(err: unknown): number {
  if (err instanceof Error && 'status' in err) return Number((err as { status?: number }).status ?? 0);
  return 0;
}

/**
 * 追问的执行：续跑已有任务；任务号失效（服务重启过、或它被删了）时，在同一段对话里另起一个任务接着跑，
 * 记录不断、用户的追问也不凭空消失。两端的 api-client 不同，提交与订阅由各端注入。
 */
export async function runFollowUp(deps: {
  state: { taskId: string; model: string; status: TaskStatus; error: string };
  prompt: string;
  continueRun: () => Promise<void>;
  submit: (prompt: string) => Promise<{ taskId: string; model?: string }>;
  subscribe: (taskId: string) => void;
  record: (role: 'user' | 'assistant', content: string) => void;
}): Promise<FollowUpResult> {
  try {
    await deps.continueRun();
    deps.record('user', deps.prompt);
    deps.subscribe(deps.state.taskId);
    return { kind: 'ok' };
  } catch (err) {
    const status = errorStatus(err);
    // 网络类失败（fetch 抛 TypeError，无 status 字段）：后端可能已受理、任务还在跑，不能判终态
    if (!status) return { kind: 'network' };
    if (status === 404) {
      try {
        const created = await deps.submit(deps.prompt);
        deps.state.taskId = created.taskId;
        deps.state.model = created.model ?? '';
        deps.state.status = 'running';
        deps.state.error = '';
        deps.record('user', deps.prompt);
        deps.subscribe(created.taskId);
        return { kind: 'ok' };
      } catch (submitErr) {
        return { kind: 'gone', message: submitErr instanceof Error ? submitErr.message : String(submitErr) };
      }
    }
    return { kind: 'error', message: err instanceof Error ? err.message : String(err) };
  }
}

/** 已结束轮次的切片缓存：同一 turn 对象复用同一份切片（同引用），
 *  下游 transcript 投影的 WeakMap 才命中——否则每个 token 都把全部历史轮重投影一遍，输出越长越卡 */
const sliceCache = new WeakMap<AgentTurn, { prompt: string; output: string; events: AgentEvent[] }>();

/** 按轮次切片：每轮只显示自己那部分正文与事件，两轮不会混成一段 */
export function sliceTurns(turns: AgentTurn[], output: string, events: AgentEvent[]): Array<{ prompt: string; output: string; events: AgentEvent[] }> {
  return turns.map((turn, index) => {
    const next = turns[index + 1];
    if (next) {
      // 已结束的轮次：区间不会再变（output 只增、events 只 push），缓存直接复用
      const hit = sliceCache.get(turn);
      if (hit) return hit;
      const slice = { prompt: turn.prompt, output: output.slice(turn.startOutput, next.startOutput), events: events.slice(turn.startEvent, next.startEvent) };
      sliceCache.set(turn, slice);
      return slice;
    }
    return { prompt: turn.prompt, output: output.slice(turn.startOutput), events: events.slice(turn.startEvent) };
  });
}

/** 服务端轮次 → 可直接铺回对话区的轮次与合并正文（事件流不在服务端记录里，回放只还原问答） */
export function replayTurns(turns: ConversationTurn[]): { output: string; turns: AgentTurn[] } {
  let output = '';
  const replayed: AgentTurn[] = [];
  turns.forEach((turn, index) => {
    if (turn.role !== 'user') return;
    // 该问的答句 = 它之后第一条助手正文（一轮一问一答，服务端就是按这个顺序追加的）
    const answer = turns.slice(index + 1).find((item) => item.role === 'assistant');
    replayed.push({ prompt: turn.content, startOutput: output.length, startEvent: 0 });
    output += answer?.content ?? '';
  });
  return { output, turns: replayed };
}

/** 会话快照：正文只留最近 2 万字、事件只留最近 200 条，避免 localStorage 被撑爆 */
const SNAPSHOT_PREFIX = 'superedu:task:';
const MAX_OUTPUT = 20000;
const MAX_EVENTS = 200;
const timers = new Map<string, number>();

export function clearSnapshot(storageKey: string): void {
  try { localStorage.removeItem(SNAPSHOT_PREFIX + storageKey); } catch { /* noop */ }
}

export function readSnapshot<S, T>(storageKey: string): { state: Partial<S>; turns: T[] } | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_PREFIX + storageKey);
    const snap = raw ? JSON.parse(raw) as { state?: Partial<S>; turns?: T[] } : null;
    return snap?.state ? { state: snap.state, turns: snap.turns ?? [] } : null;
  } catch { return null; }
}

/** 防抖落盘：400ms 内的连续变更只写一次 */
export function queueSnapshot<S extends { output: string; events: unknown[] }, T>(
  storageKey: string,
  read: () => { state: S; turns: T[] },
): void {
  if (timers.has(storageKey)) return;
  const id = window.setTimeout(() => {
    timers.delete(storageKey);
    const { state, turns } = read();
    const trimmed = { ...state, output: state.output.slice(-MAX_OUTPUT), events: state.events.slice(-MAX_EVENTS) };
    try {
      localStorage.setItem(SNAPSHOT_PREFIX + storageKey, JSON.stringify({ savedAt: Date.now(), state: trimmed, turns }));
    } catch { /* 配额满了就只保内存，不影响使用 */ }
  }, 400);
  timers.set(storageKey, id);
}
