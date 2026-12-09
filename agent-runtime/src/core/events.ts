/** 任务事件总线：append-only 日志 + 订阅分发，支持 lastEventId 断线续传（对齐 SDK 事件协议） */
import type { AgentEvent } from '../../../packages/sdk/src/index.ts';

export interface Frame { seq: number; event: AgentEvent }
type Listener = (frame: Frame) => void;

export interface EventBus {
  emit(taskId: string, event: AgentEvent): Frame;
  subscribe(taskId: string, listener: Listener, sinceSeq?: number): () => void;
  log(taskId: string): Frame[];
}

export function createEventBus(): EventBus {
  const logs = new Map<string, Frame[]>();
  const listeners = new Map<string, Set<Listener>>();
  return {
    emit(taskId, event) {
      const log = logs.get(taskId) ?? [];
      const frame: Frame = { seq: log.length + 1, event };
      log.push(frame);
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
  };
}
