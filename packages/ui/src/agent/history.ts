/**
 * 对话记录的前端投影：真相在服务端（按「账号 + 生效工作区」存），这里只做响应式列表与跨窗口同步。
 *
 * 为什么不再存 localStorage：记录属于工作空间，不属于某个浏览器。以前删侧栏一条只删了本地数组，
 * 中间对话区读的是另一份快照、服务端还留着任务帧，于是「删完了中间还有」。
 * 现在删除走服务端级联，删完广播一次，所有窗口（含正打开这段对话的那个）一起清。
 */
import { computed, reactive } from 'vue';
import {
  appendConversationTurn, clearConversations, createConversation, deleteConversation,
  fetchConversation, listConversations,
  type ConversationSummary, type ConversationTurn,
} from '@superedu/sdk';

export type { ConversationTurn };

/** 侧栏一条对话：由服务端条目映射而来，字段名沿用界面既有用法 */
export interface HistoryEntry {
  id: string;
  /** 来源页签（#/teaching 等），点开时跳回对应 Agent */
  agentId: string;
  agentLabel: string;
  /** 服务端记的平台口径：重开一段对话时要按同一个平台再起任务 */
  platform: string;
  title: string;
  at: number;
  /** 最近一次任务号：与当前对话区比对，避免把正在看的这段重复载入 */
  taskId: string;
  turnCount: number;
  preview: string;
}

const AGENT_LABELS: Record<string, string> = { teaching: '教学 Agent', office: '办公 Agent', competition: '竞赛 Agent', study: '助学 Agent' };

export function agentLabelOf(storageKey: string): string {
  const head = storageKey.replace(/^[#/]+/, '').split(/[/?]/)[0] ?? '';
  return AGENT_LABELS[head] ?? 'Agent';
}

function toEntry(item: ConversationSummary): HistoryEntry {
  return {
    id: item.id,
    agentId: item.agent,
    agentLabel: agentLabelOf(item.agent),
    platform: item.platform,
    title: item.title || '未命名对话',
    at: item.updatedAt,
    taskId: item.taskIds.at(-1) ?? '',
    turnCount: item.turnCount,
    preview: item.preview,
  };
}

export const historyStore = reactive<{
  items: HistoryEntry[]; workspace: string; loading: boolean; error: string;
}>({ items: [], workspace: '', loading: false, error: '' });

/** 当前工作空间的对话（服务端已按生效目录过滤） */
export const currentSpaceHistory = computed<HistoryEntry[]>(() => historyStore.items);

let refreshing: Promise<void> | null = null;

/** 拉一次列表：同一时刻只发一个请求，切空间/删除后的连续调用不会互相踩 */
export function refreshHistory(): Promise<void> {
  if (refreshing) return refreshing;
  historyStore.loading = true;
  refreshing = listConversations()
    .then((res) => {
      historyStore.items = res.items.map(toEntry);
      historyStore.workspace = res.workspace;
      historyStore.error = '';
    })
    .catch((err: unknown) => { historyStore.error = err instanceof Error ? err.message : String(err); })
    .finally(() => { historyStore.loading = false; refreshing = null; });
  return refreshing;
}

/** 开一段新对话：拿到服务端 id 后，后续每轮都往它身上追加 */
export async function startConversation(agentKey: string, platform: string): Promise<string> {
  const created = await createConversation({ agent: agentKey, platform: platformOf(agentKey) || platform });
  void refreshHistory();
  return created.conversation.id;
}

function platformOf(agentKey: string): string {
  const head = agentKey.replace(/^[#/]+/, '').split(/[/?]/)[0] ?? '';
  return AGENT_LABELS[head] ? head : '';
}

/** 追加一轮（用户提问 / 助手收尾）：失败不抛，界面不该因为归档没写进去而卡住 */
export async function appendTurn(
  conversationId: string,
  turn: { role: 'user' | 'assistant'; content: string; taskId?: string; roundId?: string },
): Promise<void> {
  if (!conversationId || !turn.content.trim()) return;
  try {
    await appendConversationTurn(conversationId, turn);
    void refreshHistory();
  } catch { /* 服务端不可达时本轮只留在当前界面 */ }
}

/** 这条对话还在不在：本地快照指向已删的对话时要丢掉，不能刷新后让它复活。
 *  网络故障（status 0）按「还在」处理——不能因为后端没起就把用户的记录判死。 */
export async function conversationExists(id: string): Promise<boolean> {
  if (!id) return false;
  try {
    return (await fetchConversation(id)).conversation?.id === id;
  } catch (err) {
    const status = (err as { status?: number })?.status ?? 0;
    return status !== 404;
  }
}

export async function openConversationTurns(id: string): Promise<ConversationTurn[]> {
  try {
    const res = await fetchConversation(id);
    return res.conversation.turns ?? [];
  } catch { return []; }
}

/* -------------------------------------------------------- 跨窗口 / 跨标签同步 */

const CHANNEL = 'superedu:conversations';
type ChangeMessage = { type: 'changed'; removed: string[]; workspace?: string };
const listeners = new Set<(msg: ChangeMessage) => void>();
let bc: BroadcastChannel | undefined;
if (typeof BroadcastChannel !== 'undefined') {
  bc = new BroadcastChannel(CHANNEL);
  bc.onmessage = (event: MessageEvent<ChangeMessage>) => {
    if (event.data?.type !== 'changed') return;
    for (const fn of listeners) fn(event.data);
  };
}

function broadcast(msg: ChangeMessage): void {
  try { bc?.postMessage(msg); } catch { /* 没有通道就只通知本窗口 */ }
  for (const fn of listeners) fn(msg);
}

/** 监听对话变更（含其它窗口发起的删除）：控制器据此把已删的那段从界面上摘掉 */
export function onConversationsChanged(fn: (msg: ChangeMessage) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** 删除一条：服务端级联清任务帧/断点/前文，回来后广播让所有窗口一起收 */
export async function removeHistory(id: string): Promise<void> {
  try {
    await deleteConversation(id);
    historyStore.items = historyStore.items.filter((item) => item.id !== id);
    broadcast({ type: 'changed', removed: [id] });
  } catch (err: unknown) {
    historyStore.error = err instanceof Error ? err.message : String(err);
    throw err;
  }
  void refreshHistory();
}

/** 清空当前工作空间的对话 */
export async function clearHistory(): Promise<void> {
  const removed = historyStore.items.map((item) => item.id);
  try {
    await clearConversations();
    historyStore.items = [];
    broadcast({ type: 'changed', removed });
  } catch (err: unknown) {
    historyStore.error = err instanceof Error ? err.message : String(err);
    throw err;
  }
  void refreshHistory();
}

/** 工作目录换了：记录跟着目录走，正打开的那段属于旧目录，对话区要一起清掉 */
export function notifyWorkspaceChanged(path: string): void {
  broadcast({ type: 'changed', removed: [], workspace: path });
}

/* -------------------------------------------------------- 打开历史 / 新建对话 */

/** 相对时间：侧栏一行装得下，不用精确到秒 */
export function timeLabel(at: number): string {
  const diff = Math.max(0, Math.round((Date.now() - at) / 60_000));
  if (diff < 1) return '刚刚';
  if (diff < 60) return diff + ' 分钟前';
  if (diff < 1440) return Math.round(diff / 60) + ' 小时前';
  return Math.round(diff / 1440) + ' 天前';
}

export const HISTORY_OPEN_EVENT = 'superedu:open-history';
export const NEW_CHAT_EVENT = 'superedu:new-chat';

/** 已被点名要新会话、但那一格的控制器还没建起来的槽位 */
const pendingNewChats = new Set<string>();

/**
 * 请求开新会话：不带 key 就是「当前激活页签」，带 key 就是指定那个 Agent 的对话区。
 * 点侧栏工作伙伴走后者——各 Agent 的控制器常驻内存，不指名就会把别的页签一起清空。
 */
export function requestNewChat(key = ''): void {
  if (typeof window === 'undefined') return;
  // 点名的先记下来：那一格的控制器还没建时（第一次进那个 Agent）也要生效
  if (key) pendingNewChats.add(key);
  window.dispatchEvent(new CustomEvent(NEW_CHAT_EVENT, { detail: { key } }));
}

/** 从 NEW_CHAT_EVENT 里取目标槽位（老事件没有 detail，按「当前激活」处理） */
export function newChatTarget(event: Event): string {
  const detail = (event as CustomEvent<{ key?: string }>).detail;
  return typeof detail?.key === 'string' ? detail.key : '';
}

/** 控制器刚建好时问一句：这一格是不是刚被点名要新会话（点名先到、控制器后建） */
export function consumeNewChat(key: string): boolean {
  if (!pendingNewChats.has(key)) return false;
  pendingNewChats.delete(key);
  return true;
}

let pendingOpen: HistoryEntry | null = null;

export function requestOpenHistory(entry: HistoryEntry): void {
  pendingOpen = entry;
  window.dispatchEvent(new CustomEvent<HistoryEntry>(HISTORY_OPEN_EVENT, { detail: entry }));
  window.setTimeout(() => { if (pendingOpen === entry) pendingOpen = null; }, 1500);
}

export function takePendingHistory(agentKey: string): HistoryEntry | null {
  const head = (pendingOpen?.agentId || '').split('?')[0] ?? '';
  if (!pendingOpen || head !== agentKey) return null;
  const hit = pendingOpen;
  pendingOpen = null;
  return hit;
}

/** 只让当前激活页签的对话区响应（切页签时别的控制器还活着，不该抢着载入） */
export function bindHistoryBridge(opts: { isCurrent: () => boolean; onOpen: (entry: HistoryEntry) => void }): void {
  if (typeof window === 'undefined') return;
  window.addEventListener(HISTORY_OPEN_EVENT, (event) => {
    const entry = (event as CustomEvent<HistoryEntry>).detail;
    if (!entry || !opts.isCurrent()) return;
    opts.onOpen(entry);
  });
}
