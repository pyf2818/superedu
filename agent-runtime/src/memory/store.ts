/** 任务与消息持久化：JSONL 追加写，便于审计与轨迹回放 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export interface Store {
  append(topic: string, record: unknown): void;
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
  };
}
