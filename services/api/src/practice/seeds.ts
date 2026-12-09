/**
 * 内置题库装配与补齐：
 * - `initialPracticeState()` 是首次启动的初始状态；
 * - `mergeSeedContent()` 在已存在状态文件时按 id 补齐缺失的题目集与题目。
 *   为什么要补齐：内置题库会随版本扩容（例如补变式题），若只按「文件存在就整份沿用」，
 *   老工作区永远看不到新题；补齐只新增缺失项，不动学生已有的作答与错题记录。
 */
import type { PracticeState, PracticeStore } from './store.ts';
import { seedQuestions, seedSets } from './seed.ts';
import { netQuestions, netSet } from './seed-net.ts';
import { extraQuestions } from './seed-extra.ts';

export function initialPracticeState(): PracticeState {
  const now = Date.now();
  return {
    sets: [...seedSets, netSet].map((set) => ({ ...set, createdAt: now })),
    questions: [...seedQuestions, ...netQuestions, ...extraQuestions],
    attempts: [],
    wrongs: [],
  };
}

export function mergeSeedContent(store: PracticeStore): { addedSets: number; addedQuestions: number } {
  const seed = initialPracticeState();
  const hasSet = new Set(store.state.sets.map((s) => s.id));
  const hasQuestion = new Set(store.state.questions.map((q) => q.id));
  const addedSets = seed.sets.filter((s) => !hasSet.has(s.id));
  const addedQuestions = seed.questions.filter((q) => !hasQuestion.has(q.id));
  if (!addedSets.length && !addedQuestions.length) return { addedSets: 0, addedQuestions: 0 };
  store.state.sets.push(...addedSets);
  store.state.questions.push(...addedQuestions);
  store.save();
  return { addedSets: addedSets.length, addedQuestions: addedQuestions.length };
}