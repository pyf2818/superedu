/**
 * 内核侧记忆装配：按用户缓存记忆系统、拼注入文本、任务结束沉淀经验。
 * 单独成文件是为了让 index.ts 只做「装配」，不掺记忆细节。
 */
import { readProjectMemory } from './files.ts';
import { createMemorySystem, memoryDir, type MemorySystem } from './index.ts';
import type { TaskOutcomeMemory } from './types.ts';

export interface MemoryHub {
  forUser(userId: string): MemorySystem;
  /** 注入上下文：项目记忆（文件事实） + 长期记忆命中 + 同类任务经验 */
  compose(userId: string, prompt: string, stateRoot: string): string;
  /** 任务结束沉淀：失败也要记，异常不得影响任务本身 */
  reflect(outcome: TaskOutcomeMemory, userId: string, onError: (message: string) => void): void;
}

export function createMemoryHub(dataRoot: string): MemoryHub {
  const cache = new Map<string, MemorySystem>();
  const forUser = (userId: string): MemorySystem => {
    const hit = cache.get(userId);
    if (hit) return hit;
    const created = createMemorySystem({ dir: memoryDir(dataRoot, userId) });
    cache.set(userId, created);
    return created;
  };

  return {
    forUser,
    compose(userId, prompt, stateRoot) {
      const project = readProjectMemory(stateRoot);
      const hints = forUser(userId).hints(prompt);
      return [project, hints].filter((part) => part.trim()).join('\n\n');
    },
    reflect(outcome, userId, onError) {
      try {
        forUser(userId).reflect(outcome);
      } catch (err) {
        onError(err instanceof Error ? err.message : String(err));
      }
    },
  };
}