/**
 * 定时任务前端类型：与 services/api/src/schedule/types.ts 保持同步（展示用副本）。
 */
export type ScheduleKind = 'once' | 'daily' | 'weekly' | 'cron';
export type ScheduleRunStatus = 'running' | 'completed' | 'failed' | 'skipped';

export interface ScheduleRunRecord {
  at: string;
  trigger: 'schedule' | 'manual';
  status: ScheduleRunStatus;
  taskId?: string;
  summary?: string;
  error?: string;
}

export interface ScheduleJob {
  id: string;
  name: string;
  prompt: string;
  platform: string;
  kind: ScheduleKind;
  scheduledAt?: string;
  time?: string;
  weekdays?: number[];
  cron?: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastRunAt?: string;
  lastStatus?: ScheduleRunStatus;
  history: ScheduleRunRecord[];
  /** 服务端补算的下一次触发时间（未启用或算不出时缺省） */
  nextAt?: string;
}

/** 表单草稿：新建/编辑共用 */
export interface ScheduleDraft {
  name: string;
  prompt: string;
  platform: string;
  kind: ScheduleKind;
  scheduledAt: string;
  time: string;
  weekdays: number[];
  cron: string;
}
