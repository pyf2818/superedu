/**
 * 定时调度器：CronCreate 只负责「登记」，真正到点执行靠这里。
 * 同一份 cron-core 解析、同一份 durable 文件——列表看到什么，调度器就跑什么。
 */
import type { ProtocolContext } from './types.ts';
import type { CronEntry, CronRunRecord } from './state.ts';
import { allCronEntries, dropCronEntry, nextRunAt, persistCron } from './cron-core.ts';
import { now } from './state.ts';

export type CronRunner = (prompt: string, entry: CronEntry) => Promise<{ ok: boolean; detail?: string }>;

export interface CronSchedulerOptions {
  ctx: ProtocolContext;
  run: CronRunner;
  /** 轮询间隔，默认 30s；测试里可调小 */
  intervalMs?: number;
  /** 单次 tick 最多跑几个，避免一次补跑打爆 */
  maxPerTick?: number;
  onRun?: (record: CronRunRecord, entry: CronEntry) => void;
}

export interface CronScheduler {
  /** 手动推进一轮：返回本轮真实执行过的记录（无到期任务则为空数组） */
  tick(): Promise<CronRunRecord[]>;
  start(): void;
  stop(): void;
  isRunning(): boolean;
  history(): CronRunRecord[];
}

const MAX_HISTORY = 200;

export function createCronScheduler(options: CronSchedulerOptions): CronScheduler {
  const { ctx, run } = options;
  const intervalMs = options.intervalMs ?? 30_000;
  const maxPerTick = options.maxPerTick ?? 5;
  const records: CronRunRecord[] = [];
  let timer: ReturnType<typeof setInterval> | undefined;
  let ticking = false;

  function remember(record: CronRunRecord): void {
    records.push(record);
    if (records.length > MAX_HISTORY) records.splice(0, records.length - MAX_HISTORY);
    ctx.state.cronRuns.push(record);
    if (ctx.state.cronRuns.length > MAX_HISTORY) ctx.state.cronRuns.splice(0, ctx.state.cronRuns.length - MAX_HISTORY);
  }

  function advance(entry: CronEntry, at: number): void {
    if (!entry.recurring) {
      dropCronEntry(ctx, entry.id);
      return;
    }
    try {
      entry.nextRunAt = nextRunAt(entry.cron, at);
      if (ctx.state.cron.has(entry.id)) ctx.state.cron.set(entry.id, entry);
      persistCron(ctx);
    } catch {
      dropCronEntry(ctx, entry.id);
    }
  }

  async function tick(): Promise<CronRunRecord[]> {
    if (ticking) return [];
    ticking = true;
    const done: CronRunRecord[] = [];
    try {
      const due = allCronEntries(ctx)
        .filter((entry) => entry.nextRunAt <= now(ctx))
        .slice(0, maxPerTick);
      for (const entry of due) {
        const at = now(ctx);
        let ok = false;
        let detail = '';
        try {
          const out = await run(entry.prompt, entry);
          ok = out.ok;
          detail = out.detail ?? '';
        } catch (err) {
          detail = err instanceof Error ? err.message : String(err);
        }
        const record: CronRunRecord = { cronId: entry.id, at, ok, detail };
        remember(record);
        done.push(record);
        entry.lastRunAt = at;
        entry.lastStatus = ok ? 'ok' : 'failed';
        entry.runs = (entry.runs ?? 0) + 1;
        advance(entry, at);
        options.onRun?.(record, entry);
      }
    } finally {
      ticking = false;
    }
    return done;
  }

  return {
    tick,
    start() {
      if (timer) return;
      timer = setInterval(() => {
        void tick();
      }, intervalMs);
      // 定时器不应把进程钉住：服务退出时不再等它
      const handle = timer as unknown as { unref?: () => void };
      handle.unref?.();
    },
    stop() {
      if (!timer) return;
      clearInterval(timer);
      timer = undefined;
    },
    isRunning: () => Boolean(timer),
    history: () => [...records],
  };
}