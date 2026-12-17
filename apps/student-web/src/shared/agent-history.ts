/**
 * 对话 ↔ 空间历史 的桥接：把一轮轮问答归档到当前工作空间，或把历史条目还原成可渲染的轮次。
 * useAgentTask 只负责调用这里，不再自己拼存储细节。
 */
import { saveHistory, type HistoryEntry } from '@superedu/ui';
import type { AgentEvent } from '@superedu/sdk';

/** 一轮对话：记下起点，渲染时按轮次切开正文与事件（同一任务里连续追问时用） */
export interface AgentTurn { prompt: string; startOutput: number; startEvent: number }

/** 页签 → 业务名：历史条目上要能看出「当时在哪个 Agent 里聊的」 */
const AGENT_LABELS: Record<string, string> = { teaching: '教学 Agent', office: '办公 Agent', competition: '竞赛 Agent', study: '助学 Agent', '/': '助学 Agent' };

export function agentLabelOf(storageKey: string): string {
  const head = storageKey.replace(/^[#/]+/, '').split(/[/?]/)[0] ?? '';
  return AGENT_LABELS[head] ?? 'Agent';
}

/** 把当前对话收进当前空间的历史（同一 taskId 覆盖同一条，不刷碎片） */
export function archiveRun(storageKey: string, taskId: string, slices: Array<{ prompt: string; output: string }>): void {
  const turns = slices.map((slice) => ({ prompt: slice.prompt, output: slice.output }));
  const first = turns[0];
  if (!first?.prompt.trim()) return;
  saveHistory({ agentId: storageKey, agentLabel: agentLabelOf(storageKey), taskId, turns });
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

/** 历史条目 → 可直接铺回对话区的轮次与合并正文 */
export function replayHistory(entry: HistoryEntry): { taskId: string; output: string; turns: AgentTurn[] } {
  let output = '';
  const turns: AgentTurn[] = [];
  for (const turn of entry.turns) {
    turns.push({ prompt: turn.prompt, startOutput: output.length, startEvent: 0 });
    output += turn.output;
  }
  return { taskId: entry.taskId || 'history-' + entry.id, output, turns };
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