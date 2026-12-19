/**
 * 内核侧记忆装配：按用户缓存记忆系统、拼注入文本、任务结束沉淀经验。
 * 单独成文件是为了让 index.ts 只做「装配」，不掺记忆细节。
 */
import { readProjectMemory } from './files.ts';
import { createMemorySystem, memoryDir, type MemorySystem } from './index.ts';
import type { TaskOutcomeMemory } from './types.ts';
import type { MindPlatform } from '../../../packages/sdk/src/index.ts';
import { readAgentSoul, readUserProfile } from './profile-files.ts';
import { mindContext, profileContext } from './context-parts.ts';

export interface MemoryHub {
  forUser(userId: string): MemorySystem;
  /**
   * 注入上下文：项目记忆（文件事实）+ 用户画像 + 长期记忆命中 + 同类任务经验 + 当前 Agent 的灵魂。
   * 记忆检索沿用 memory.hints（中文二元组分词），画像与灵魂是在它之上追加的段落，不替代它。
   */
  compose(userId: string, prompt: string, stateRoot: string, platform?: string): string;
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
    compose(userId, prompt, stateRoot, platform) {
      const project = readProjectMemory(stateRoot);
      const memory = forUser(userId);
      const soulPlatform = (platform === 'study' ? 'study' : platform ?? 'general') as MindPlatform;
      const mind = {
        platform: soulPlatform,
        soul: readAgentSoul(stateRoot, userId, soulPlatform),
        // 管理视图需要的列表字段；注入文本只用灵魂与经验，记忆检索交给下面的 hints
        skills: [], workflows: [], memories: [],
        experiences: memory.experience.all().filter((e) => e.signature.startsWith(soulPlatform + ':')),
      };
      const profile = profileContext(readUserProfile(stateRoot, userId));
      return [project, profile, memory.hints(prompt), mindContext(mind, prompt)]
        .filter((part) => part.trim()).join('\n\n');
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