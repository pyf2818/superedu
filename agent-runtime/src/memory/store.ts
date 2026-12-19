/** 任务与消息持久化：JSONL 追加写，便于审计与轨迹回放 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** 带 taskId 的落盘主题：删除任务时按这份清单逐文件清，漏一个就等于「删了但还能捞回来」 */
const TASK_TOPICS = ['frames', 'tasks', 'approvals', 'memory'];

export interface Store {
  append(topic: string, record: unknown): void;
  /** 按 taskId 抹掉落盘记录：返回清掉的行数（对话删除的级联用，删完要能说清删了多少） */
  purge(taskIds: string[]): number;
}

export function createStore(dataDir: string): Store {
  mkdirSync(dataDir, { recursive: true });
  return {
    append(topic, record) {
      // 目录可能被外部清理（例如游客登出时销毁试用沙箱）：缺了就补，不能让一条审计写不进去就把进程带崩
      try {
        appendFileSync(join(dataDir, topic + '.jsonl'), JSON.stringify({ at: Date.now(), record }) + '\n', 'utf8');
      } catch (err) {
        if ((err as { code?: string }).code !== 'ENOENT') throw err;
        mkdirSync(dataDir, { recursive: true });
        appendFileSync(join(dataDir, topic + '.jsonl'), JSON.stringify({ at: Date.now(), record }) + '\n', 'utf8');
      }
    },
    purge(taskIds) {
      const wanted = new Set(taskIds.filter(Boolean));
      if (!wanted.size) return 0;
      let removed = 0;
      for (const topic of TASK_TOPICS) {
        const file = join(dataDir, topic + '.jsonl');
        if (!existsSync(file)) continue;
        let lines: string[];
        try { lines = readFileSync(file, 'utf8').split('\n'); } catch { continue; }
        const kept = lines.filter((line) => {
          if (!line.trim()) return true;
          // 坏行留着：删除操作不该顺手改写它看不懂的内容
          try {
            const parsed = JSON.parse(line) as { record?: { taskId?: string } };
            const taskId = parsed.record?.taskId ?? '';
            if (taskId && wanted.has(taskId)) { removed += 1; return false; }
          } catch { return true; }
          return true;
        });
        if (kept.length === lines.length) continue;
        try { writeFileSync(file, kept.join('\n'), 'utf8'); } catch { /* 读不写得动就只清内存态 */ }
      }
      return removed;
    },
  };
}
