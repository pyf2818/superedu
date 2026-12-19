/**
 * 记忆系统门面：短期（会话）+ 长期（检索）+ 经验（教训）+ 进化（建议）。
 * 对外只暴露 remember / search / forget / reflect / hints，内核与工具都用这一份，避免两套记忆各说各话。
 */
import { join } from 'node:path';
import { createShortMemory, type ShortMemory } from './short.ts';
import { createLongMemory, tokens } from './long.ts';
import { createExperience, type Experience } from './experience.ts';
import type { AdviceRecord, MemoryKind, MemoryRecord, MemoryStats, TaskOutcomeMemory } from './types.ts';

export interface MemorySystemOptions {
  /** 记忆根目录：默认放 stateRoot/.data/memory，跟任务状态同一个钥匙管理 */
  dir: string;
  shortChars?: number;
  shortItems?: number;
}

export interface MemorySystem {
  short: ShortMemory;
  remember(input: { text: string; kind?: MemoryKind; key?: string; tags?: string[]; source?: string }): MemoryRecord;
  search(query: string, limit?: number): MemoryRecord[];
  /** 管理视图读全量；模型注入仍按 query 检索，避免全部记忆挤占上下文 */
  all(): MemoryRecord[];
  forget(idOrKey: string): boolean;
  /** 任务结束调用：记教训并重算建议，返回本次沉淀的建议 */
  reflect(outcome: TaskOutcomeMemory): { signature: string; advice: AdviceRecord[] };
  /** 注入上下文用的提示块：检索到的长期记忆 + 该类任务的经验建议 */
  hints(query: string, limit?: number): string;
  adviceFor(query: string): AdviceRecord[];
  stats(): MemoryStats;
  experience: Experience;
}

const MAX_HINT_CHARS = 1200;

/** 用户级记忆目录：内核注入与 memory.* 工具共用同一条路径，避免「记了却搜不到」 */
export function memoryDir(dataRoot: string, userId: string): string {
  const safe = String(userId || 'anon').replace(/[^A-Za-z0-9_-]/g, '_');
  return join(dataRoot, 'memory', safe || 'anon');
}

export function createMemorySystem(options: MemorySystemOptions): MemorySystem {
  const dir = options.dir;
  const short = createShortMemory({ maxChars: options.shortChars ?? 4000, maxItems: options.shortItems ?? 40 });
  const long = createLongMemory(dir);
  const experience = createExperience(join(dir, 'experience'));

  function adviceForQuery(query: string, limit = 2): AdviceRecord[] {
    const terms = tokens(query);
    const scored = experience.all().map((item) => {
      const pool = tokens(item.text + ' ' + item.signature);
      let hit = 0;
      for (const term of terms) if (pool.includes(term)) hit += 1;
      const overlap = terms.length ? hit / terms.length : 0;
      return { item, score: overlap + item.strength * 0.5 };
    });
    const matched = scored.filter((row) => row.score > 0.35).sort((a, b) => b.score - a.score).slice(0, limit);
    // 没匹配到就用强度最高的通用经验，避免「明明有经验却一条都不提示」
    const fallback = matched.length ? [] : [...experience.all()].sort((a, b) => b.strength - a.strength).slice(0, 1);
    return [...matched.map((row) => row.item), ...fallback];
  }

  function hints(query: string, limit = 3): string {
    const facts = query.trim() ? long.search(query, limit) : [];
    const advice = adviceForQuery(query, 2);
    const lines: string[] = [];
    if (facts.length) {
      lines.push('### 长期记忆命中');
      for (const fact of facts) lines.push('- [' + fact.kind + '] ' + fact.text.slice(0, 200));
    }
    if (advice.length) {
      lines.push('### 经验建议（来自同类任务历史）');
      for (const item of advice) lines.push('- ' + item.text + '（强度 ' + item.strength + '）');
    }
    const digest = short.digest(600);
    if (digest) {
      lines.push('### 会话近况');
      lines.push(digest);
    }
    const out = lines.join('\n');
    return out.length > MAX_HINT_CHARS ? out.slice(0, MAX_HINT_CHARS) + '\n…（记忆提示已截断）' : out;
  }

  return {
    short,
    remember(input) {
      const record = long.save(input);
      short.add('system', '已记住：' + record.text.slice(0, 120), { pinned: input.kind === 'preference' });
      return record;
    },
    search: (query, limit) => long.search(query, limit),
    all: long.all,
    forget: (idOrKey) => long.forget(idOrKey),
    reflect(outcome) {
      const lesson = experience.record(outcome);
      experience.learn();
      const advice = experience.advise(lesson.signature, 2);
      short.add('assistant', (outcome.ok ? '完成任务：' : '任务未完成：') + outcome.summary.slice(0, 160));
      return { signature: lesson.signature, advice };
    },
    hints,
    adviceFor: (query) => adviceForQuery(query, 3),
    stats: () => ({ short: short.size(), facts: long.stats().facts, lessons: experience.lessons().length, advice: experience.all().length }),
    experience,
  };
}

export type { AdviceRecord, LessonRecord, MemoryRecord, MemoryKind, MemoryStats, TaskOutcomeMemory } from './types.ts';
export { signatureOf } from './experience.ts';
export { redact } from './long.ts';