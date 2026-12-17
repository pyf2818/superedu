/** 任务状态机：把 SSE 事件流折叠成界面需要的状态，视图不再自己拼事件 */
import { computed, effectScope, reactive, shallowRef, watch } from 'vue';
import type { AgentEvent, ArtifactRef, Citation, PlanStep, RiskLevel, TaskStatus } from '@superedu/sdk';
import { continueTaskRun } from '@superedu/sdk';
import { cancelTask, decideApproval, submitTask, subscribeTaskEvents } from './api-client.ts';
import type { ApprovalDecision, SubmitInput } from './api-client.ts';
import { submitOptions } from '@superedu/ui';
import { rememberTurn } from '../shared/agent-memory.ts';
import { type HistoryEntry } from '@superedu/ui';
import { archiveRun, clearSnapshot, queueSnapshot, readSnapshot, replayHistory, sliceTurns, type AgentTurn } from '../shared/agent-history.ts';
import { bindHistoryBridge, NEW_CHAT_EVENT, takePendingHistory } from '@superedu/ui';
import { studentExtras } from './student-task-extras.ts';
export type { AgentTurn } from '../shared/agent-history.ts';
export interface ApprovalView { approvalId: string; level: RiskLevel; action: string; preview: string }
export interface AgentTaskState {
  taskId: string;
  status: TaskStatus;
  plan: PlanStep[];
  events: AgentEvent[];
  artifacts: ArtifactRef[];
  output: string;
  citations: Citation[];
  approval: ApprovalView | null;
  summary: string;
  error: string;
  model: string;
  busy: boolean;
  /** 事件流断开时的提示：界面据此显示「连接中断，点击重连」，不假装还在执行 */
  streamError: string;
}
const TERMINAL: TaskStatus[] = ['completed', 'failed', 'cancelled', 'needs_revision'];
/** 会话状态按页签共享：切走再回来、刷新后都能接着看（原来组件卸载就 dispose，等于清空对话） */
const controllers = new Map<string, ReturnType<typeof createController>>();
/** 槽位按路由路径分、不带查询串：?prompt= / ?doc= 跳转与裸路径共用一份控制器，切换 Agent 不会丢对话 */
function defaultKey(): string {
  const hash = typeof location !== 'undefined' ? location.hash.replace(/^#/, '').split('?')[0] : '';
  return hash || 'default';
}
export function useAgentTask(key?: string): ReturnType<typeof createController> {
  const slot = key ?? defaultKey();
  const hit = controllers.get(slot);
  if (hit) return hit;
  const created = createController(slot);
  controllers.set(slot, created);
  return created;
}
function createController(storageKey: string) {
  const state = reactive<AgentTaskState>({
    taskId: '',
    status: 'created',
    plan: [],
    events: [],
    artifacts: [],
    output: '',
    citations: [],
    approval: null,
    summary: '',
    error: '',
    model: '',
    busy: false,
    streamError: '',
  });
  const turns = shallowRef<AgentTurn[]>([]);
  let unsubscribe: (() => void) | undefined;
  /** 已收到的最后一帧序号：重连与追问都从这里续，不重放旧事件 */
  let lastSeq = 0;
  function subscribe(taskId: string): void {
    unsubscribe?.();
    state.streamError = '';
    unsubscribe = subscribeTaskEvents(
      taskId,
      (event, seq) => {
        if (seq > lastSeq) lastSeq = seq;
        apply(event);
      },
      () => { state.streamError = '连接中断，点击重连'; },
      lastSeq,
    );
  }

  /** 断流后手动重连：同一任务号 + 已收帧序号，服务端只补发新帧 */
  function reconnect(): void {
    if (!state.taskId) return;
    subscribe(state.taskId);
  }

  function reset(): void {
    clearSnapshot(storageKey);
    unsubscribe?.();
    unsubscribe = undefined;
    lastSeq = 0;
    if (tokenTimer !== undefined) { clearTimeout(tokenTimer); tokenTimer = undefined; }
    tokenBuf = '';
    turns.value = [];
    Object.assign(state, {
      taskId: '', status: 'created', plan: [], events: [], artifacts: [], output: '',
      citations: [], approval: null, summary: '', error: '', streamError: '',
    });
  }

  function beginTurn(prompt: string): void {
    turns.value = [...turns.value, {
      prompt,
      startOutput: state.output.length,
      startEvent: state.events.length,
    }];
  }

  function upsert(artifact: ArtifactRef): void {
    const index = state.artifacts.findIndex((item) => item.id === artifact.id);
    if (index >= 0) state.artifacts.splice(index, 1, artifact);
    else state.artifacts.push(artifact);
  }

  /** token 攒批：逐 token 写响应式字符串会让投影与渲染每帧全跑一遍，80ms 合一段，观感仍是流式 */
  let tokenBuf = '';
  let tokenTimer: ReturnType<typeof setTimeout> | undefined;
  const flushTokens = (): void => {
    if (tokenTimer !== undefined) { clearTimeout(tokenTimer); tokenTimer = undefined; }
    if (tokenBuf) { state.output += tokenBuf; tokenBuf = ''; }
  };

  function apply(event: AgentEvent): void {
    // token 只累进 output：不进 events，避免每 token 触发全量投影／深监听遍历／历史重放
    if (event.type === 'token') {
      tokenBuf += event.delta;
      if (tokenTimer === undefined) tokenTimer = setTimeout(flushTokens, 80);
      return;
    }
    // 非 token 帧先把攒下的正文落下，保证正文与事件顺序一致
    flushTokens();
    state.events.push(event);
    if (event.type === 'task.started') {
      state.plan = event.plan;
      state.status = 'running';
      return;
    }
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
      rememberTurn(storageKey, turns.value, event.summary, state.output);
      return;
    }
    if (event.type === 'task.failed') {
      state.status = 'failed';
      state.error = event.message;
      state.approval = null;
    }
  }

  /** 新对话：先把上一段收进当前空间的对话历史，再清空提交 */
  function archiveCurrent(): void { flushTokens(); archiveRun(storageKey, state.taskId, slices()); }

  async function start(input: SubmitInput): Promise<boolean> {
    archiveCurrent();
    reset();
    beginTurn(input.prompt);
    state.busy = true;
    try {
      const created = await submitTask({ ...submitOptions(), ...input });
      state.taskId = created.taskId;
      state.model = created.model ?? '';
      // 拿到任务号就落进侧栏历史：不等跑完，侧栏立刻能看到这条新会话
      archiveCurrent();
      subscribe(created.taskId);
      return true;
    } catch (err) {
      state.status = 'failed';
      state.error = '提交失败：' + (err instanceof Error ? err.message : String(err)) + '（请确认服务已启动：npm run dev:api）';
      return false;
    } finally {
      state.busy = false;
    }
  }

  /**
   * 同一任务内继续追问：走服务端续跑接口，计划、产物与对话都接着上一轮，不清空既有状态。
   * 任务号不变，事件流在终态时已被客户端关闭，这里按已收帧序号重新挂上。
   */
  async function followUp(prompt: string, reasoningEffort?: 'low' | 'medium' | 'high'): Promise<boolean> {
    if (!state.taskId) return false;
    beginTurn(prompt);
    state.status = 'running';
    state.error = '';
    state.busy = true;
    try {
      await continueTaskRun(state.taskId, { prompt, ...(reasoningEffort ? { reasoningEffort } : {}) });
      subscribe(state.taskId);
      return true;
    } catch (err) {
      // 网络类失败（fetch 抛 TypeError，无 status 字段）：后端可能已受理、任务还在跑，不能判终态——
      // 保留 running、重挂监听等补帧；后端明确报错（ApiError 带 status）才是真失败
      const network = !(err instanceof Error && 'status' in err && ((err as { status?: number }).status ?? 0) > 0);
      if (network && state.taskId) {
        state.status = 'running';
        state.streamError = '追问请求中断，重连中';
        subscribe(state.taskId);
        return true;
      }
      state.status = 'failed';
      state.error = '追问失败：' + (err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      state.busy = false;
    }
  }
  async function decide(decision: ApprovalDecision): Promise<void> {
    const current = state.approval;
    if (!current || !state.taskId) return;
    try {
      await decideApproval(state.taskId, current.approvalId, decision);
      state.approval = null;
      state.status = 'running';
    } catch (err) {
      state.error = '审批提交失败：' + (err instanceof Error ? err.message : String(err));
    }
  }

  async function cancel(): Promise<void> {
    if (!state.taskId) return;
    try { await cancelTask(state.taskId); } catch { /* 取消失败不阻塞界面 */ }
  }

  const { attach, fail, markRunning, pushTurn } = studentExtras({ state, reset, subscribe, beginTurn });

  function dispose(): void {
    flushTokens();
    unsubscribe?.();
    unsubscribe = undefined;
  }

  /** 按轮次切片（实现见 agent-history.ts，含同引用缓存） */
  function slices(): Array<{ prompt: string; output: string; events: AgentEvent[] }> {
    return sliceTurns(turns.value, state.output, state.events);
  }

  const active = computed(() => !TERMINAL.includes(state.status));
  const persist = (): void => queueSnapshot(storageKey, () => ({ state, turns: turns.value }));
  function restore(): void {
    const snap = readSnapshot<AgentTaskState, AgentTurn>(storageKey);
    if (!snap?.state?.taskId) return;
    Object.assign(state, snap.state);
    turns.value = snap.turns;
    // 上次没结束的任务：直接续流，界面看到的是「还在跑」而不是空白
    if (!TERMINAL.includes(state.status)) subscribe(state.taskId);
  }

  /** 打开侧栏里的历史：把那一轮问答重新铺回对话区，可以接着追问 */
  function loadArchive(entry: HistoryEntry): void {
    // 点到的就是当前控制器里这段对话（可能还在跑）：保留实时状态，别拿归档快照覆盖
    if (entry.taskId && entry.taskId === state.taskId) return;
    // 切走前先保存当前会话，运行中的对话不会因点开别的历史而丢失
    archiveCurrent();
    reset();
    const replay = replayHistory(entry);
    Object.assign(state, { taskId: replay.taskId, status: 'completed', output: replay.output });
    turns.value = replay.turns;
  }

  function newChat(): void { archiveCurrent(); reset(); }
  restore();
  bindHistoryBridge({ isCurrent: () => storageKey === defaultKey(), onOpen: loadArchive });
  const pendingHistory = takePendingHistory(storageKey);
  if (pendingHistory) loadArchive(pendingHistory);
  // 顶栏唯一的「新建对话」入口：只清当前激活的 Agent，别的槽位不动
  window.addEventListener(NEW_CHAT_EVENT, () => { if (storageKey === defaultKey()) newChat(); });
  // 控制器活在模块级 controllers 里、比视图活得久：watcher 必须放进游离作用域，
  // 否则切换其他 Agent 页签（视图卸载）时被组件 scope 一并停掉，之后状态变化不再落历史/快照。
  effectScope(true).run(() => {
    // 只盯会改变快照的浅层信号：deep watch 在流式输出时每个 token 都遍历整棵响应式树
    watch(
      () => [state.status, state.taskId, state.summary, state.error, state.output.length, state.events.length, state.artifacts.length, state.approval, state.plan.length],
      persist,
    );
    watch(turns, persist, { deep: true });
    // 状态一离开 created 就落一次历史（开跑/暂停/收尾/追问都算）：侧栏不用等收尾才看得到。
    // paused 也落一次：服务重启会让内存里的任务消失，快照是唯一能恢复的记录。
    watch(() => state.status, (status) => { if (status !== 'created') archiveCurrent(); });
  });

  return { state, active, turns, start, followUp, attach, fail, markRunning, pushTurn, decide, cancel, reset, newChat, dispose, reconnect, slices, loadArchive };
}
