/** 检查点：每一步结束落盘，支持中断后从最近一步恢复（长任务 60 分钟不丢工作）
 *
 * 为什么存这么多：断点恢复要能「接着上一步往下跑」，只存步数是不够的——
 * 产物清单、对话历史与已产出文件路径都得在，否则恢复出来的任务等于从头再来。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ArtifactRef } from '../../../packages/sdk/src/index.ts';
import type { ModelMessage } from '../models/provider.ts';
import type { RuntimePlanStep, TaskInput } from './types.ts';

export interface Checkpoint {
  taskId: string;
  status: string;
  input: TaskInput;
  steps: RuntimePlanStep[];
  cursor: number;
  /** 产物引用（完整）：恢复后要能继续验真与再交付，不能只有 id */
  artifacts: ArtifactRef[];
  /** 已产出文件：路径要留着，恢复后才知道哪些文件已经写过 */
  produced?: Array<{ artifact: ArtifactRef; path?: string }>;
  /** 对话历史：恢复后模型仍看得见前文 */
  history?: ModelMessage[];
  updatedAt: number;
}

export interface CheckpointStore {
  save(cp: Checkpoint): void;
  load(taskId: string): Checkpoint | undefined;
  /** 列出全部断点：服务启动时用它把中断的任务重新挂出来 */
  list(): Checkpoint[];
  /** 删除断点：对话删除后不能再被「断点恢复」捞回来 */
  remove(taskId: string): void;
}

export function createCheckpointStore(dir: string): CheckpointStore {
  mkdirSync(dir, { recursive: true });
  const store = {
    save(cp: Checkpoint): void {
      writeFileSync(join(dir, cp.taskId + '.json'), JSON.stringify(cp, null, 2), 'utf8');
    },
    load(taskId: string): Checkpoint | undefined {
      const p = join(dir, taskId + '.json');
      if (!existsSync(p)) return undefined;
      try { return JSON.parse(readFileSync(p, 'utf8')) as Checkpoint; } catch { return undefined; }
    },
    list(): Checkpoint[] {
      let names: string[] = [];
      try { names = readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { return []; }
      const out: Checkpoint[] = [];
      for (const name of names) {
        const cp = store.load(name.replace(/\.json$/, ''));
        if (cp) out.push(cp);
      }
      return out.sort((a, b) => a.updatedAt - b.updatedAt);
    },
    remove(taskId: string): void {
      // 只删本任务那一个文件：force 让「本来就没有」不算错
      try { rmSync(join(dir, taskId + '.json'), { force: true }); } catch { /* 删不掉就留着，不阻塞对话删除 */ }
    },
  };
  return store;
}
