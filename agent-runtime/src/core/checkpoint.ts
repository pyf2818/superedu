/** 检查点：每一步结束落盘，支持中断后从最近一步恢复（长任务 60 分钟不丢工作） */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RuntimePlanStep, TaskInput } from './types.ts';

export interface Checkpoint {
  taskId: string;
  status: string;
  input: TaskInput;
  steps: RuntimePlanStep[];
  cursor: number;
  artifacts: string[];
  updatedAt: number;
}

export interface CheckpointStore {
  save(cp: Checkpoint): void;
  load(taskId: string): Checkpoint | undefined;
}

export function createCheckpointStore(dir: string): CheckpointStore {
  mkdirSync(dir, { recursive: true });
  return {
    save(cp) {
      writeFileSync(join(dir, cp.taskId + '.json'), JSON.stringify(cp, null, 2), 'utf8');
    },
    load(taskId) {
      const p = join(dir, taskId + '.json');
      if (!existsSync(p)) return undefined;
      try { return JSON.parse(readFileSync(p, 'utf8')) as Checkpoint; } catch { return undefined; }
    },
  };
}
