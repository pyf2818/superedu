/** 任务状态机：把 SSE 事件流折叠成界面需要的状态，视图不再自己拼事件 */
import { computed, effectScope, reactive, shallowRef, watch } from 'vue';
import type { AgentEvent, ArtifactRef, Citation, PlanStep, RiskLevel, TaskStatus } from '@superedu/sdk';
import { continueTaskRun } from '@superedu/sdk';
import { cancelTask, decideApproval, submitTask, subscribeTaskEvents } from './api-client.ts';
import type { SubmitInput } from './api-client.ts';
import { submitOptions } from '@superedu/ui';
import { rememberTurn } from '../shared/agent-memory.ts';
import {
  bindHistoryBridge, clearSnapshot, consumeNewChat, conversationExists, createRunControls, createRunFolder,
  newChatTarget, NEW_CHAT_EVENT, onConversationsChanged, openConversationTurns, queueSnapshot, readSnapshot,
  recoverTaskProgress, replayTurns, runFollowUp, sliceTurns, startConversation, takePendingHistory, type AgentTurn, type HistoryEntry,
} from '@superedu/ui';
import { studentExtras } from './student-task-extras.ts';
export type { AgentTurn } from '@superedu/ui';
export interface ApprovalView { approvalId: string; level: RiskLevel; action: string; preview: string }
export interface AgentTaskState {
  taskId: string;
  /** 这段对话在服务端的条目 id：删除、恢复、跨窗口同步都以它为钥匙 */
  conversationId: string;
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
  /** 事件流断开提示：界面显示「连接中断，点击重连」 */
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
    conversationId: '',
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
  /** 上一次提交的口径（平台/知识库/沙箱）：任务号失效时按同一口径另起一个任务 */
  let lastSubmit: SubmitInput | null = null;
  function subscribe(taskId: string): void {
    unsubscribe?.();
    state.streamError = '';
    unsubscribe = subscribeTaskEvents(
      taskId,
      (event, seq) => {
        if (seq > lastSeq) lastSeq = seq;
        folder.apply(event);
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
    lastSubmit = null;
    folder.flush();
    turns.value = [];
    Object.assign(state, {
      taskId: '', conversationId: '', status: 'created', plan: [], events: [], artifacts: [], output: '',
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

  // 事件流折叠（token 攒批 / 计划 / 产物 / 审批 / 终态）与教师端共用 packages/ui 实现
  const folder = createRunFolder(state, () => {
    rememberTurn(storageKey, turns.value, state.summary, state.output);
    recordAnswer();
  });
  // 入档、审批、取消共用一份实现；答句取本轮切片（多轮追问不串句）
  const { recordTurn, recordAnswer, decide, cancel } = createRunControls({
    state,
    answer: () => { folder.flush(); return slices().at(-1)?.output?.trim() ?? ''; },
    decideApproval,
    cancelTask,
  });

  async function start(input: SubmitInput): Promise<boolean> {
    reset();
    beginTurn(input.prompt);
    state.busy = true;
    lastSubmit = input;
    try {
      const created = await submitTask({ ...submitOptions(), ...input });
      state.taskId = created.taskId;
      state.model = created.model ?? '';
      // 记录建不出来（后端不通）也不该挡住对话：留空，这一段只在当前界面里
      state.conversationId = await startConversation(storageKey, input.platform).catch(() => '');
      recordTurn('user', input.prompt);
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

  /** 同一任务内追问：走续跑接口，计划/产物/对话接着上一轮；任务号不变，按已收帧序号重挂流 */
  async function followUp(prompt: string, reasoningEffort?: 'low' | 'medium' | 'high'): Promise<boolean> {
    if (!state.taskId) return false;
    beginTurn(prompt);
    state.status = 'running';
    state.error = '';
    state.busy = true;
    try {
      const result = await runFollowUp({
        state,
        prompt,
        continueRun: async () => { await continueTaskRun(state.taskId, { prompt, ...(reasoningEffort ? { reasoningEffort } : {}) }); },
        // 任务号失效时按上一次的口径另起一个任务：同一段对话里接着跑，记录不断
        submit: (text) => {
          if (!lastSubmit) throw new Error('没有可复用的提交口径');
          return submitTask({ ...submitOptions(), ...lastSubmit, prompt: text });
        },
        subscribe,
        record: recordTurn,
      });
      if (result.kind === 'ok') return true;
      if (result.kind === 'network') {
        state.status = 'running';
        state.streamError = '追问请求中断，重连中';
        subscribe(state.taskId);
        return true;
      }
      state.status = 'failed';
      state.error = result.kind === 'gone'
        ? '追问失败：这段对话的任务已不存在（服务重启或记录已删），点顶栏「新对话」重开一段'
        : '追问失败：' + result.message;
      return false;
    } finally {
      state.busy = false;
    }
  }
  const { attach, fail, markRunning, pushTurn } = studentExtras({ state, reset, subscribe, beginTurn });

  function dispose(): void {
    folder.flush();
    unsubscribe?.();
    unsubscribe = undefined;
  }

  /** 按轮次切片（实现见 packages/ui 的 conversation-run.ts，含同引用缓存） */
  function slices(): Array<{ prompt: string; output: string; events: AgentEvent[] }> {
    return sliceTurns(turns.value, state.output, state.events);
  }

  // 没有任务号就不算在跑：新对话停在 created 态时不能锁住输入框
  const active = computed(() => Boolean(state.taskId) && !TERMINAL.includes(state.status));
  const persist = (): void => queueSnapshot(storageKey, () => ({ state, turns: turns.value }));
  function restore(): void {
    const snap = readSnapshot<AgentTaskState, AgentTurn>(storageKey);
    if (!snap?.state?.taskId) return;
    // 快照没有服务端对话 id：这段记录服务器上不存在（老数据/后端不通），不能占着对话区，直接丢
    if (!snap.state.conversationId) {
      clearSnapshot(storageKey);
      return;
    }
    Object.assign(state, snap.state);
    turns.value = snap.turns;
    // 服务端没有这条对话（被删/换了空间）：快照跟着丢，不能刷新后复活
    if (state.conversationId) {
      void conversationExists(state.conversationId).then((alive) => { if (!alive) reset(); });
    }
    // 上次没结束的任务：直接续流，界面看到的是「还在跑」而不是空白
    if (!TERMINAL.includes(state.status)) subscribe(state.taskId);
  }

  /** 打开侧栏里的对话：问答铺回 + 回放任务帧；任务还在跑就从最后一帧续流，不丢进度 */
  async function loadArchive(entry: HistoryEntry): Promise<void> {
    // 点到的就是当前这段（可能还在跑）：保留实时状态，别拿归档覆盖
    if (entry.id === state.conversationId) return;
    reset();
    const recorded = await openConversationTurns(entry.id);
    const replay = replayTurns(recorded);
    Object.assign(state, { conversationId: entry.id, taskId: entry.taskId, status: 'completed', output: replay.output });
    turns.value = replay.turns;
    // 记下这段对话的口径：任务号失效时按同一平台另起任务
    lastSubmit = { platform: entry.platform as SubmitInput['platform'], prompt: '', kbBaseIds: [] };
    // 任务可能还在服务端跑着：回放落盘帧，再从最后一帧续流（先落序号再订阅，不重放旧帧）
    const { seq, live } = await recoverTaskProgress(state, entry.taskId);
    lastSeq = seq;
    if (live) subscribe(entry.taskId);
    persist();
  }

  function newChat(): void { reset(); }
  // 点伙伴先到、控制器后建：这一格刚被点名要新会话，别把旧快照铺回来
  if (consumeNewChat(storageKey)) reset();
  else restore();
  bindHistoryBridge({ isCurrent: () => storageKey === defaultKey(), onOpen: (entry) => { void loadArchive(entry); } });
  const pendingHistory = takePendingHistory(storageKey);
  if (pendingHistory) void loadArchive(pendingHistory);
  // 别处删掉了正打开的这段：对话区一起清空，不留「侧栏没了中间还在」
  onConversationsChanged((msg) => {
    // 目录换了：正打开的那段属于旧目录，一并清掉
    if (msg.workspace && state.conversationId) { reset(); return; }
    if (state.conversationId && msg.removed.includes(state.conversationId)) reset();
  });
  // 「新建对话」两个入口：顶栏清当前激活页签，侧栏伙伴点名清那一个
  window.addEventListener(NEW_CHAT_EVENT, (event) => {
    const key = newChatTarget(event);
    if (key) {
      if (key !== storageKey) return;
      consumeNewChat(key); // 这一格由我处理，待办清掉
      newChat();
      return;
    }
    if (storageKey === defaultKey()) newChat();
  });
  // 控制器比视图活得久：watcher 必须放游离作用域，否则切页签被组件 scope 停掉，不再落快照
  effectScope(true).run(() => {
    // 只盯会改变快照的浅层信号：deep watch 在流式输出时每个 token 都遍历整棵响应式树
    watch(
      () => [state.status, state.taskId, state.conversationId, state.summary, state.error, state.output.length, state.events.length, state.artifacts.length, state.approval, state.plan.length],
      persist,
    );
    watch(turns, persist, { deep: true });
  });

  return { state, active, turns, storageKey, recordTurn, start, followUp, attach, fail, markRunning, pushTurn, decide, cancel, reset, newChat, dispose, reconnect, slices, loadArchive };
}
