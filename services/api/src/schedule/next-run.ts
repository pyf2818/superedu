/**
 * 下一次触发时间计算：一次性、每天、每周、cron 四种。
 */
import type { ScheduleKind } from './types.ts';
import { parseCron } from './cron.ts';
import type { CronFields } from './cron.ts';

export interface TriggerShape {
  kind: ScheduleKind;
  scheduledAt?: string;
  time?: string;
  weekdays?: number[];
  cron?: string;
}

/** HH:MM 拆成 [小时, 分钟]，非法返回 null */
export function parseHm(time: string): [number, number] | null {
  const matched = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!matched) return null;
  const hour = Number(matched[1]);
  const minute = Number(matched[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return [hour, minute];
}

/** JS 的 0 是周日，这里归一成 1=周一 … 7=周日 */
export function weekdayNum(date: Date): number {
  const day = date.getDay();
  return day === 0 ? 7 : day;
}

function nextDaily(time: string, after: Date): Date | null {
  const hm = parseHm(time);
  if (!hm) return null;
  const next = new Date(after.getTime());
  next.setSeconds(0, 0);
  next.setHours(hm[0], hm[1], 0, 0);
  if (next.getTime() <= after.getTime()) next.setDate(next.getDate() + 1);
  return next;
}

function nextWeekly(time: string, weekdays: number[], after: Date): Date | null {
  const hm = parseHm(time);
  if (!hm || weekdays.length === 0) return null;
  for (let offset = 0; offset <= 7; offset += 1) {
    const candidate = new Date(after.getTime());
    candidate.setDate(candidate.getDate() + offset);
    if (weekdays.indexOf(weekdayNum(candidate)) < 0) continue;
    candidate.setHours(hm[0], hm[1], 0, 0);
    if (candidate.getTime() > after.getTime()) return candidate;
  }
  return null;
}

/** 按天推进，找当前时刻之后第一个命中的 cron 时刻；最多看 3660 天 */
export function nextCronRun(fields: CronFields, after: Date): Date | null {
  const probe = new Date(after.getTime());
  probe.setSeconds(0, 0);
  for (let day = 0; day <= 3660; day += 1) {
    const month = probe.getMonth() + 1;
    const dom = probe.getDate();
    const dow = probe.getDay();
    const monthHit = fields.months === null || fields.months.indexOf(month) >= 0;
    const domHit = fields.doms === null || fields.doms.indexOf(dom) >= 0;
    const dowHit = fields.dows === null || fields.dows.indexOf(dow) >= 0;
    // 标准 cron：日与星期都受限时取「或」，只限一个取该字段
    let dayHit: boolean;
    if (fields.doms !== null && fields.dows !== null) dayHit = domHit || dowHit;
    else if (fields.doms !== null) dayHit = domHit;
    else if (fields.dows !== null) dayHit = dowHit;
    else dayHit = true;
    if (monthHit && dayHit) {
      for (const hour of fields.hours) {
        for (const minute of fields.minutes) {
          const candidate = new Date(probe.getTime());
          candidate.setHours(hour, minute, 0, 0);
          if (candidate.getTime() > after.getTime()) return candidate;
        }
      }
    }
    probe.setDate(probe.getDate() + 1);
    probe.setHours(0, 0, 0, 0);
  }
  return null;
}

/** 统一入口：返回 after 之后的下一次触发时刻；无法解析返回 null */
export function nextRunAt(shape: TriggerShape, after: Date): Date | null {
  if (shape.kind === 'once') {
    if (!shape.scheduledAt) return null;
    const at = new Date(shape.scheduledAt);
    if (Number.isNaN(at.getTime())) return null;
    return at.getTime() > after.getTime() ? at : null;
  }
  if (shape.kind === 'daily') {
    return shape.time ? nextDaily(shape.time, after) : null;
  }
  if (shape.kind === 'weekly') {
    return shape.time ? nextWeekly(shape.time, shape.weekdays ?? [], after) : null;
  }
  if (shape.kind === 'cron') {
    if (!shape.cron) return null;
    const parsed = parseCron(shape.cron);
    return parsed.ok ? nextCronRun(parsed.value, after) : null;
  }
  return null;
}
