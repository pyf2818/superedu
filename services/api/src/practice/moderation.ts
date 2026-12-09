/** 题目集预审：把「哪些字段参与扫描」固定在服务端，避免调用方只扫题干而漏掉解析与选项 */
import type { RawQuestionInput } from './authoring.ts';
import { precheck, type PrecheckResult, type SafetyStore } from '../safety/review.ts';

export function moderateSet(
  safety: SafetyStore,
  meta: { ownerId: string; course: string; title: string; questions: RawQuestionInput[] },
): PrecheckResult {
  const parts = [meta.title, meta.course];
  for (const q of meta.questions) {
    parts.push(q.stem, q.explanation, ...q.options.map((o) => o.text));
  }
  return precheck(safety, {
    kind: 'practice-set',
    title: meta.title,
    ownerId: meta.ownerId,
    role: 'teacher',
    text: parts.join('\n'),
  });
}