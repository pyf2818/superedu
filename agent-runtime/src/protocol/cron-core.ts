/** cron 解析与持久化的共用底座：CronCreate/CronList 与调度器必须用同一套解析，不能各算一套 */
import type { ProtocolContext } from './types.ts';
import { loadDurableCron, saveDurableCron, type CronEntry } from './state.ts';

const MINUTE = 60_000;
const MAX_SCAN_MINUTES = 366 * 24 * 60;

export function parseCron(expr: string): number[][] {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) throw new Error('cron 需要 5 段：分 时 日 月 周');
  const bounds: Array<[number, number]> = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 6]];
  return fields.map((field, i) => {
    const [min, max] = bounds[i] as [number, number];
    const out = new Set<number>();
    for (const part of field.split(',')) {
      const stepMatch = part.match(/^(.+)\/(\d+)$/);
      const base = stepMatch ? (stepMatch[1] as string) : part;
      const step = stepMatch ? Number(stepMatch[2]) : 1;
      let from = min;
      let to = max;
      if (base !== '*') {
        const range = base.split('-');
        from = Number(range[0]);
        to = range.length > 1 ? Number(range[1]) : from;
      }
      for (let v = from; v <= to; v += step) out.add(v);
    }
    return [...out].sort((a, b) => a - b);
  });
}

/** 从 from 之后找第一个匹配时刻（本地时间，按分钟对齐） */
export function nextRunAt(expr: string, from: number): number {
  const [minutes, hours, doms, months, dows] = parseCron(expr) as [number[], number[], number[], number[], number[]];
  const start = new Date(from);
  start.setSeconds(0, 0);
  start.setMinutes(start.getMinutes() + 1);
  for (let i = 0; i < MAX_SCAN_MINUTES; i += 1) {
    const t = new Date(start.getTime() + i * MINUTE);
    const domOk = doms.includes(t.getDate());
    const dowOk = dows.includes(t.getDay());
    if (
      minutes.includes(t.getMinutes()) &&
      hours.includes(t.getHours()) &&
      months.includes(t.getMonth() + 1) &&
      (domOk || dowOk) &&
      (doms.length === 31 || dows.length === 7 ? domOk || dowOk : domOk && dowOk)
    ) {
      return t.getTime();
    }
  }
  throw new Error('cron 表达式在一年内没有触发点：' + expr);
}

export function humanSchedule(expr: string, recurring: boolean): string {
  return (recurring ? '每 ' : '一次：') + expr;
}

/** 会话内条目 + 落盘条目合并：重启后 durable 任务仍要出现在列表里 */
export function allCronEntries(ctx: ProtocolContext): CronEntry[] {
  const merged = new Map<string, CronEntry>();
  for (const entry of loadDurableCron(ctx)) merged.set(entry.id, entry);
  for (const entry of ctx.state.cron.values()) merged.set(entry.id, entry);
  return [...merged.values()].sort((a, b) => a.nextRunAt - b.nextRunAt);
}

export function persistCron(ctx: ProtocolContext): void {
  saveDurableCron(
    ctx,
    [...ctx.state.cron.values()].filter((entry) => entry.durable),
  );
}

/** 一次性任务跑完必须从两处都删掉，否则重启后会被重新加载 */
export function dropCronEntry(ctx: ProtocolContext, id: string): void {
  ctx.state.cron.delete(id);
  persistCron(ctx);
}