/**
 * 定时任务触发方式与执行状态的展示文案（纯函数，不放组件里，方便复用）。
 */
import type { ScheduleJob, ScheduleRunStatus } from './types.ts';

export const KIND_LABEL: Record<string, string> = {
  once: '一次',
  daily: '每天',
  weekly: '每周',
  cron: 'cron'
};

export const WEEKDAY_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 1, label: '周一' },
  { value: 2, label: '周二' },
  { value: 3, label: '周三' },
  { value: 4, label: '周四' },
  { value: 5, label: '周五' },
  { value: 6, label: '周六' },
  { value: 7, label: '周日' }
];

export const RUN_STATUS_LABEL: Record<ScheduleRunStatus, string> = {
  running: '执行中',
  completed: '完成',
  failed: '失败',
  skipped: '已跳过'
};

const RUN_STATUS_TONE: Record<ScheduleRunStatus, 'primary' | 'success' | 'danger' | 'neutral'> = {
  running: 'primary',
  completed: 'success',
  failed: 'danger',
  skipped: 'neutral'
};

export function runStatusTone(status: ScheduleRunStatus): 'primary' | 'success' | 'danger' | 'neutral' {
  return RUN_STATUS_TONE[status];
}

function pad(n: number): string {
  return n < 10 ? '0' + n : String(n);
}

/** 把服务端 ISO 时间格式化成界面用的本地时间 */
export function formatWhen(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

/** ISO → <input type="datetime-local"> 的值（yyyy-MM-ddTHH:mm，按本地时区） */
export function toLocalInput(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    'T' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

/** <input type="datetime-local"> 的值 → ISO（无效输入返回 null） */
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** 一句话描述触发规则，列表与卡片共用 */
export function describeTrigger(job: ScheduleJob): string {
  if (job.kind === 'once') return '一次 · ' + formatWhen(job.scheduledAt);
  if (job.kind === 'daily') return '每天 ' + (job.time ?? '');
  if (job.kind === 'weekly') {
    const days = (job.weekdays ?? []).map((d) => WEEKDAY_OPTIONS.find((o) => o.value === d)?.label ?? String(d));
    return '每周 ' + days.join('、') + ' ' + (job.time ?? '');
  }
  return 'cron · ' + (job.cron ?? '');
}
