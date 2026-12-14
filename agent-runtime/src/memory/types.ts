/** 记忆系统类型：短期（会话窗口）/ 长期（可检索事实）/ 经验（任务教训）/ 进化（沉淀建议） */

export type MemoryKind = 'fact' | 'preference' | 'lesson' | 'advice';

export interface MemoryRecord {
  id: string;
  kind: MemoryKind;
  /** 去重键：同 key 视为同一件事，后写覆盖前写，避免长期记忆越存越脏 */
  key: string;
  text: string;
  tags: string[];
  /** 被召回次数：召回多说明有用，排序时加权 */
  hits: number;
  createdAt: number;
  updatedAt: number;
  source?: string;
}

export interface LessonRecord {
  signature: string;
  platform: string;
  intent: string;
  ok: boolean;
  notes: string[];
  at: number;
}

export interface AdviceRecord {
  id: string;
  signature: string;
  text: string;
  evidence: string[];
  /** 0–1，越高越该被写进提示 */
  strength: number;
  updatedAt: number;
}

export interface MemoryStats {
  short: number;
  facts: number;
  lessons: number;
  advice: number;
}

export interface TaskOutcomeMemory {
  platform: string;
  intent: string;
  prompt: string;
  ok: boolean;
  summary: string;
  revisions?: string[];
}