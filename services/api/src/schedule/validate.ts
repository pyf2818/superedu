/**
 * 定时任务入参校验：清洗控制字符、长度上限、触发表达式解析。
 * 校验失败一律给中文原因，由路由回 400。
 */
import type { Platform } from '../../../../packages/sdk/src/index.ts';
import type { JobFields, ScheduleKind } from './types.ts';
import { parseCron } from './cron.ts';
import { parseHm } from './next-run.ts';

export type Validated = { ok: true; value: JobFields } | { ok: false; message: string };

const PLATFORMS: Platform[] = ['teaching', 'office', 'competition', 'study', 'general'];
const KINDS: ScheduleKind[] = ['once', 'daily', 'weekly', 'cron'];

/** 去掉除换行、制表以外的控制字符（用码点判断，避免正则里的控制字符被 lint 拦下） */
export function cleanText(raw: string): string {
  let out = '';
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    const allowed = code === 10 || code === 9;
    if (code >= 32 || allowed) out += ch;
  }
  return out.trim();
}

function pickString(body: { [key: string]: unknown }, key: string): string {
  const value = body[key];
  return typeof value === 'string' ? value : '';
}

function fail(message: string): Validated {
  return { ok: false, message };
}

export function validateFields(raw: unknown): Validated {
  if (!raw || typeof raw !== 'object') return fail('请求体必须是 JSON 对象');
  const body = raw as { [key: string]: unknown };
  const name = cleanText(pickString(body, 'name'));
  if (name.length === 0) return fail('任务名称不能为空');
  if (name.length > 60) return fail('任务名称不能超过 60 个字');
  const prompt = cleanText(pickString(body, 'prompt'));
  if (prompt.length === 0) return fail('任务内容（提示词）不能为空');
  if (prompt.length > 2000) return fail('任务内容不能超过 2000 个字');
  const platformRaw = pickString(body, 'platform');
  const platform = PLATFORMS.indexOf(platformRaw as Platform) >= 0 ? (platformRaw as Platform) : 'teaching';
  const kindRaw = pickString(body, 'kind');
  if (KINDS.indexOf(kindRaw as ScheduleKind) < 0) {
    return fail('触发方式只能是 once、daily、weekly 或 cron');
  }
  const kind = kindRaw as ScheduleKind;
  const fields: JobFields = { name, prompt, platform, kind };
  if (kind === 'once') {
    const at = pickString(body, 'scheduledAt');
    const timestamp = Date.parse(at);
    if (!at || Number.isNaN(timestamp)) return fail('请选择有效的执行日期与时间');
    if (timestamp <= Date.now()) return fail('执行时间必须晚于当前时间');
    fields.scheduledAt = new Date(timestamp).toISOString();
  } else if (kind === 'daily' || kind === 'weekly') {
    const time = pickString(body, 'time');
    if (!parseHm(time)) return fail('执行时刻格式应为 时:分（如 08:30）');
    fields.time = time.trim();
    if (kind === 'weekly') {
      const rawDays = Array.isArray(body.weekdays) ? body.weekdays : [];
      const days: number[] = [];
      for (const item of rawDays) {
        if (typeof item !== 'number' || !Number.isInteger(item) || item < 1 || item > 7) {
          return fail('星期取值应为 1-7（1 是周一，7 是周日）');
        }
        if (days.indexOf(item) < 0) days.push(item);
      }
      if (days.length === 0) return fail('每周重复至少要选一天');
      fields.weekdays = days.sort(function (a, b) {
        return a - b;
      });
    }
  } else {
    const cron = pickString(body, 'cron').trim();
    const parsed = parseCron(cron);
    if (!cron) return fail('cron 表达式不能为空');
    if (!parsed.ok) return fail(parsed.message);
    fields.cron = cron;
  }
  return { ok: true, value: fields };
}
