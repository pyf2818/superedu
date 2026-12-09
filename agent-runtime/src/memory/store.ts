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
      appendFileSync(join(dataDir, topic + '.jsonl'), JSON.stringify({ at: Date.now(), record }) + '\n', 'utf8');
    },
  };
}
