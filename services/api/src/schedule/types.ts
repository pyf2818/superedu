/**
 * 定时任务类型：任务定义与执行历史的唯一形状。
 * 前端 apps/teacher-web/src/features/schedule/types.ts 另有一份展示用副本，两边字段保持同步。
 */
import type { Platform, UserRole } from '../../../../packages/sdk/src/index.ts';

export type ScheduleKind = 'once' | 'daily' | 'weekly' | 'cron';

export type ScheduleRunStatus = 'running' | 'completed' | 'failed' | 'skipped';

/** 一条执行记录：到点（或手动）触发的结果；running 会被后续终态事件原位更新 */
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
  platform: Platform;
  kind: ScheduleKind;
  /** once：计划时间（ISO）；daily/weekly：HH:MM；weekly 另有 weekdays（1=周一 … 7=周日） */
  scheduledAt?: string;
  time?: string;
  weekdays?: number[];
  /** 高级选项：5 段 cron（分 时 日 月 周） */
  cron?: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastRunAt?: string;
  lastStatus?: ScheduleRunStatus;
  /** 归属快照：到点触发时以它还原任务所有者身份（不依赖会话） */
  ownerId: string;
  ownerName: string;
  ownerRole: UserRole;
  ownerOrgName: string;
  history: ScheduleRunRecord[];
}

/** 路由入参校验后的干净字段（创建/编辑共用） */
export interface JobFields {
  name: string;
  prompt: string;
  platform: Platform;
  kind: ScheduleKind;
  scheduledAt?: string;
  time?: string;
  weekdays?: number[];
  cron?: string;
}

/** 任务所有者快照（创建定时任务时由登录身份写入） */
export interface ScheduleOwner {
  id: string;
  name: string;
  role: UserRole;
  orgName: string;
}
