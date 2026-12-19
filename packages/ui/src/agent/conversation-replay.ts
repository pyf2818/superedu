/** 会话记录回放：把服务端落盘的事件帧折回界面状态，记录里的工作切走再回来不丢进度 */
import type { ReplayFrame, TaskStatus } from '@superedu/sdk';
import { fetchTaskReplay, fetchTaskSnapshot } from '@superedu/sdk';
import { createRunFolder } from './conversation-run.ts';
import type { FoldState } from './conversation-run.ts';

/**
 * 把落盘事件帧回放进状态（计划/思考/产物/正文），返回最后一帧序号；收尾副作用不跑（答句早已入档）。
 * 任务已结束、正文由记录的答句铺回时传 includeTokens=false，免得 token 帧把正文再叠一遍。
 */
export function replayFrames(state: FoldState, frames: ReplayFrame[], includeTokens = true): number {
  const folder = createRunFolder(state, () => { /* 回放不收尾 */ });
  let lastSeq = 0;
  for (const frame of frames) {
    if (!includeTokens && frame.event.type === 'token') continue;
    folder.apply(frame.event);
    if (frame.seq > lastSeq) lastSeq = frame.seq;
  }
  folder.flush();
  return lastSeq;
}

/** 终态名单：与两端状态机同口径（needs_revision 也算收尾，别把「待复核」当「已完成」拖着） */
const TERMINAL_STATUS: TaskStatus[] = ['completed', 'failed', 'cancelled', 'needs_revision'];

/**
 * 记录里的工作接着看：任务还在服务端跑 → 回放落盘帧，返回最后一帧序号与 live=true（调用方先落序号再续流，免得从头重放）；
 * 已结束 → 记下真实终态与总结。任务随服务重启消失时不炸，返回 live=false（保持已铺回的问答记录）。
 */
export async function recoverTaskProgress(state: FoldState, taskId: string): Promise<{ seq: number; live: boolean }> {
  try {
    const snap = await fetchTaskSnapshot(taskId);
    state.status = snap.status as TaskStatus;
    if (TERMINAL_STATUS.includes(snap.status as TaskStatus)) {
      state.summary = snap.summary ?? state.summary;
      // 已结束：正文由记录的答句铺回，不重放帧；但要记住最后一帧序号，
      // 用户在这段记录上追问时从这里续流，别把上一轮的帧再叠一遍
      return { seq: snap.lastSeq ?? 0, live: false };
    }
    // 正文已由记录的答句铺回：跳过 token 帧，免得叠一遍
    const seq = replayFrames(state, (await fetchTaskReplay(taskId)).frames, false);
    state.status = 'running';
    return { seq, live: true };
  } catch {
    return { seq: 0, live: false };
  }
}
