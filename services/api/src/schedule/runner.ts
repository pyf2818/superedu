/**
 * 定时任务触发循环：单进程 setInterval（默认 15 秒一拍）。
 * 只触发「启用中、且到点时刻落在本进程启动之后」的任务；
 * 进程启动前已经错过的计划如实记 skipped，不补跑。
 * 触发的任务由 submitFor 以任务所有者身份走与手动提交相同的链路（含审批门），
 * 终态由 submitFor 内部订阅事件回填执行历史，本循环只管「该不该触发」。
 */
import type { ScheduleIndex, ScheduleStore } from './store.ts';
import type { ScheduleJob, ScheduleRunRecord } from './types.ts';
import { nextRunAt } from './next-run.ts';

export type SubmitResult =
  | { ok: true; taskId: string }
  | { ok: false; error: string };

export interface ScheduleRunnerOptions {
  index: ScheduleIndex;
  store: ScheduleStore;
  /** 以任务所有者身份提交一轮 Agent 任务（含终态回填）；失败原因写入执行历史 */
  submitFor(job: ScheduleJob, root: string): SubmitResult;
  tickMs?: number;
}

export interface ScheduleRunner {
  start(): void;
  stop(): void;
  tick(nowMs?: number): void;
  /** 立即手动运行一次（记 manual 历史，不改变启用状态与周期基准） */
  runNow(job: ScheduleJob, root: string): SubmitResult;
}

const DEFAULT_TICK_MS = 15_000;

function scheduleRuns(job: ScheduleJob): ScheduleRunRecord[] {
  return job.history.filter(function (run) {
    return run.trigger === 'schedule';
  });
}

export function createScheduleRunner(options: ScheduleRunnerOptions): ScheduleRunner {
  const { index, store } = options;
  const tickMs = options.tickMs ?? DEFAULT_TICK_MS;
  const processStart = Date.now();
  let timer: ReturnType<typeof setInterval> | null = null;

  function fire(root: string, job: ScheduleJob, trigger: ScheduleRunRecord['trigger'], nowMs: number): SubmitResult {
    const at = new Date(nowMs).toISOString();
    const submitted = options.submitFor(job, root);
    if (!submitted.ok) {
      store.appendRun(root, job.id, { at, trigger, status: 'failed', error: submitted.error });
      return submitted;
    }
    store.appendRun(root, job.id, { at, trigger, status: 'running', taskId: submitted.taskId });
    return submitted;
  }

  function tickOnce(root: string, job: ScheduleJob, nowMs: number): void {
    if (scheduleRuns(job).length > 0) return;
    const at = Date.parse(job.scheduledAt ?? '');
    if (!job.scheduledAt || Number.isNaN(at)) {
      store.appendRun(root, job.id, {
        at: new Date(nowMs).toISOString(),
        trigger: 'schedule',
        status: 'skipped',
        error: '计划时间无效，已跳过并自动停用'
      });
      store.setEnabled(root, job.id, false);
      return;
    }
    if (at > nowMs) return;
    if (at < processStart) {
      store.appendRun(root, job.id, {
        at: new Date(nowMs).toISOString(),
        trigger: 'schedule',
        status: 'skipped',
        error: '服务未运行，已错过计划时间，不再补跑'
      });
      store.setEnabled(root, job.id, false);
      return;
    }
    fire(root, job, 'schedule', nowMs);
  }

  function tickRecurring(root: string, job: ScheduleJob, nowMs: number): void {
    const runs = scheduleRuns(job);
    const lastRun = runs.length > 0 ? Date.parse(runs[runs.length - 1]?.at ?? '') : NaN;
    const createdAt = Date.parse(job.createdAt);
    const baseMs = Math.max(
      Number.isNaN(lastRun) ? 0 : lastRun,
      Number.isNaN(createdAt) ? 0 : createdAt,
      processStart
    );
    const next = nextRunAt(job, new Date(baseMs));
    if (!next || next.getTime() > nowMs) return;
    fire(root, job, 'schedule', nowMs);
  }

  function tick(nowMs?: number): void {
    const now = nowMs ?? Date.now();
    for (const entry of index.entries()) {
      const job = store.find(entry.root, entry.id);
      if (!job) {
        index.remove(entry.id);
        continue;
      }
      if (entry.ownerId !== job.ownerId) index.put(entry.id, { root: entry.root, ownerId: job.ownerId });
      if (!job.enabled) continue;
      if (job.kind === 'once') tickOnce(entry.root, job, now);
      else tickRecurring(entry.root, job, now);
    }
  }

  return {
    start() {
      if (timer) return;
      timer = setInterval(function () {
        tick();
      }, tickMs);
      timer.unref?.();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
    runNow(job, root) {
      return fire(root, job, 'manual', Date.now());
    },
    tick
  };
}
