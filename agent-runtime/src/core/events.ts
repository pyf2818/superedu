/** 任务事件总线：append-only 日志 + 订阅分发，支持 lastEventId 断线续传（对齐 SDK 事件协议） */
import type { AgentEvent } from '../../../packages/sdk/src/index.ts';

export interface Frame { seq: number; event: AgentEvent }
type Listener = (frame: Frame) => void;

export interface EventBus {
  emit(taskId: string, event: AgentEvent): Frame;
  subscribe(taskId: string, listener: Listener, sinceSeq?: number): () => void;
  log(taskId: string): Frame[];
  /** 彻底忘掉一个任务：内存日志、序号、订阅者一起清（删除对话时调用，不留可读副本） */
  drop(taskId: string): void;
}

/** 内存里每个任务最多留多少帧：超出丢最旧的。落盘副本（frames.jsonl）才是完整回放来源 */
const MAX_MEMORY_FRAMES = 2000;

export function createEventBus(): EventBus {
  const logs = new Map<string, Frame[]>();
  const listeners = new Map<string, Set<Listener>>();
  // 帧序号单独记：内存日志会裁剪，不能拿数组长度当序号（否则裁剪后序号会重复）
  const seqs = new Map<string, number>();
  return {
    emit(taskId, event) {
      const log = logs.get(taskId) ?? [];
      const seq = (seqs.get(taskId) ?? 0) + 1;
      seqs.set(taskId, seq);
      const frame: Frame = { seq, event };
      log.push(frame);
      // 帧数无上限时内存会随 token 增量线性涨：只留最近一段，完整回放走落盘
      if (log.length > MAX_MEMORY_FRAMES) log.splice(0, log.length - MAX_MEMORY_FRAMES);
      logs.set(taskId, log);
      for (const listener of listeners.get(taskId) ?? []) listener(frame);
      return frame;
    },
    subscribe(taskId, listener, sinceSeq = 0) {
      for (const frame of logs.get(taskId) ?? []) if (frame.seq > sinceSeq) listener(frame);
      const set = listeners.get(taskId) ?? new Set<Listener>();
      set.add(listener);
      listeners.set(taskId, set);
      return () => { set.delete(listener); };
    },
    log(taskId) {
      return logs.get(taskId) ?? [];
    },
    drop(taskId) {
      logs.delete(taskId);
      seqs.delete(taskId);
      // 订阅者不通知就丢弃：删除即终态，正在看的连接拿不到新帧，界面按「任务不存在」收
      listeners.delete(taskId);
    },
  };
}
