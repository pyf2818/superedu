/**
 * 空间内的对话历史：每个工作空间各存一套，存在本机。
 *
 * 为什么不由服务端列出：任务/会话在服务端是按用户存的，没有「哪个目录」这一维；
 * 而用户要的是「回到这个文件夹，能看到当时在这里聊过什么」。路径是本机概念，
 * 历史跟着路径走最直观，也不会把别人的目录记录串进来。
 */
import { computed, reactive } from 'vue';
import { activeSpace } from './workspace-spaces.ts';

export interface HistoryTurn { prompt: string; output: string }

export interface HistoryEntry {
  id: string;
  spaceId: string;
  /** 来源页签（教学/办公/竞赛），用于回到对应页面继续 */
  agentId: string;
  agentLabel: string;
  title: string;
  at: number;
  taskId: string;
  turns: HistoryTurn[];
}

const STORAGE_KEY = 'superedu:space-history';
/** 每个空间最多留 30 条：再多侧栏也翻不动，还会挤掉 localStorage */
const MAX_PER_SPACE = 30;
const MAX_TURNS = 8;
const MAX_TURN_CHARS = 1200;
/** 用户删掉的对话按 taskId 记一笔，防止追问 / 快照重放把同一条「复活」 */
const DELETED_KEY = 'superedu:space-history-deleted';
const MAX_DELETED = 200;

interface StoreShape { items: HistoryEntry[] }

function read(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<StoreShape>;
    return Array.isArray(parsed.items) ? parsed.items.filter((item) => item && item.spaceId) : [];
  } catch {
    return [];
  }
}

function write(items: HistoryEntry[]): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ items })); } catch { /* 满了就只留内存 */ }
}

function deletedTaskIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_KEY);
    const list = raw ? JSON.parse(raw) as string[] : [];
    return new Set(Array.isArray(list) ? list : []);
  } catch { return new Set(); }
}

function markDeleted(taskId: string): void {
  if (!taskId) return;
  const ids = [...deletedTaskIds(), taskId].slice(-MAX_DELETED);
  try { localStorage.setItem(DELETED_KEY, JSON.stringify(ids)); } catch { /* 记不住就算了，最坏是多留一条 */ }
}

export const historyStore = reactive<{ items: HistoryEntry[] }>({ items: read() });

/** 当前空间的历史，最近的排前面 */
export const currentSpaceHistory = computed<HistoryEntry[]>(() => {
  const spaceId = activeSpace.value?.id ?? '';
  if (!spaceId) return [];
  return historyStore.items.filter((item) => item.spaceId === spaceId).sort((a, b) => b.at - a.at);
});

function clip(text: string): string {
  const clean = text.trim();
  return clean.length > MAX_TURN_CHARS ? clean.slice(0, MAX_TURN_CHARS) + '…' : clean;
}

export function titleOf(prompt: string): string {
  const line = prompt.replace(/\s+/g, ' ').trim();
  return line.length > 30 ? line.slice(0, 30) + '…' : line || '未命名对话';
}

/** 存一段对话：同一任务多次追问会覆盖同一条，不会刷出一堆碎片 */
export function saveHistory(input: {
  agentId: string;
  agentLabel: string;
  taskId: string;
  turns: HistoryTurn[];
}): HistoryEntry | null {
  const space = activeSpace.value;
  if (!space) return null;
  // 用户删过这个任务：不再写回，否则追问 / 重放会让刚删的记录复活
  if (input.taskId && deletedTaskIds().has(input.taskId)) return null;
  const turns = input.turns
    .filter((turn) => turn.prompt.trim() || turn.output.trim())
    .slice(-MAX_TURNS)
    .map((turn) => ({ prompt: clip(turn.prompt), output: clip(turn.output) }));
  const first = turns[0];
  if (!first) return null;

  const others = historyStore.items.filter((item) => !(item.spaceId === space.id && input.taskId && item.taskId === input.taskId));
  const entry: HistoryEntry = {
    id: 'h-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
    spaceId: space.id,
    agentId: input.agentId,
    agentLabel: input.agentLabel,
    title: titleOf(first.prompt),
    at: Date.now(),
    taskId: input.taskId,
    turns,
  };
  const sameSpace = [entry, ...others.filter((item) => item.spaceId === space.id)].slice(0, MAX_PER_SPACE);
  const kept = others.filter((item) => item.spaceId !== space.id);
  historyStore.items = [...sameSpace, ...kept];
  write(historyStore.items);
  return entry;
}

export function removeHistory(id: string): void {
  const hit = historyStore.items.find((item) => item.id === id);
  if (hit) markDeleted(hit.taskId);
  historyStore.items = historyStore.items.filter((item) => item.id !== id);
  write(historyStore.items);
}

/** 相对时间：侧栏一行装得下，不用精确到秒 */
export function timeLabel(at: number): string {
  const diff = Math.max(0, Math.round((Date.now() - at) / 60_000));
  if (diff < 1) return '刚刚';
  if (diff < 60) return diff + ' 分钟前';
  if (diff < 1440) return Math.round(diff / 60) + ' 小时前';
  return Math.round(diff / 1440) + ' 天前';
}

/** 打开历史：用事件通知当前对话页载入，避免侧栏与页面互相 import */
export const HISTORY_OPEN_EVENT = 'superedu:open-history';

/** 新建对话：顶栏统一一个入口，当前激活的对话页收到后自行清空 */
export const NEW_CHAT_EVENT = 'superedu:new-chat';

export function requestNewChat(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(NEW_CHAT_EVENT));
}

/** 跨页打开时目标页是懒加载的：先挂起，等目标控制器创建时领走；一秒半没人领就作废 */
let pendingOpen: HistoryEntry | null = null;

export function requestOpenHistory(entry: HistoryEntry): void {
  pendingOpen = entry;
  window.dispatchEvent(new CustomEvent<HistoryEntry>(HISTORY_OPEN_EVENT, { detail: entry }));
  window.setTimeout(() => { if (pendingOpen === entry) pendingOpen = null; }, 1500);
}

/** 新建控制器时领走挂起的历史条目：目标页加载慢于跨页跳转定时器也不会漏开 */
export function takePendingHistory(agentKey: string): HistoryEntry | null {
  const head = (pendingOpen?.agentId || '').split('?')[0] ?? '';
  if (!pendingOpen || head !== agentKey) return null;
  const hit = pendingOpen;
  pendingOpen = null;
  return hit;
}

/** 只让当前激活页签的对话区响应（切页签时别的 controller 还活着，不该抢着载入） */
export function bindHistoryBridge(opts: { isCurrent: () => boolean; onOpen: (entry: HistoryEntry) => void }): void {
  if (typeof window === 'undefined') return;
  window.addEventListener(HISTORY_OPEN_EVENT, (event) => {
    const entry = (event as CustomEvent<HistoryEntry>).detail;
    if (!entry || !opts.isCurrent()) return;
    opts.onOpen(entry);
  });
}
