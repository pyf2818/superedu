/**
 * 经验与自我进化：任务结束记一条教训；同类任务积累到 2 条以上才沉淀建议（不靠一次失败就下结论）。
 * 「进化」在这里是可审计的：建议有证据、有强度、会被衰减，不会无限膨胀。
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AdviceRecord, LessonRecord, TaskOutcomeMemory } from './types.ts';
import { tokens } from './long.ts';

const MAX_LESSONS = 500;
const MAX_ADVICE = 40;

/** 任务签名：平台 + 意图 + 提示词关键词，用来判断「是不是同一类活」 */
export function signatureOf(input: { platform: string; intent: string; prompt: string }): string {
  const words = tokens(input.prompt).slice(0, 4).sort();
  return input.platform + ':' + input.intent + ':' + (words.join('+') || '-');
}

export interface Experience {
  record(outcome: TaskOutcomeMemory): LessonRecord;
  learn(): AdviceRecord[];
  advise(signature: string, limit?: number): AdviceRecord[];
  lessons(): LessonRecord[];
  all(): AdviceRecord[];
}

export function createExperience(dir: string): Experience {
  const lessonFile = join(dir, 'lessons.jsonl');
  const adviceFile = join(dir, 'advice.json');
  const lessons: LessonRecord[] = [];
  let advice: AdviceRecord[] = [];

  if (existsSync(lessonFile)) {
    for (const line of readFileSync(lessonFile, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        lessons.push(JSON.parse(line) as LessonRecord);
      } catch {
        // 坏行跳过
      }
    }
  }
  if (existsSync(adviceFile)) {
    try {
      advice = JSON.parse(readFileSync(adviceFile, 'utf8')) as AdviceRecord[];
    } catch {
      advice = [];
    }
  }

  function notesOf(outcome: TaskOutcomeMemory): string[] {
    const notes: string[] = [];
    if (outcome.ok) notes.push('成功路径：' + outcome.summary.slice(0, 120));
    else notes.push('失败点：' + outcome.summary.slice(0, 120));
    for (const rev of outcome.revisions ?? []) notes.push('待修订：' + rev.slice(0, 100));
    return notes;
  }

  function learn(): AdviceRecord[] {
    const groups = new Map<string, LessonRecord[]>();
    for (const lesson of lessons.slice(-MAX_LESSONS)) {
      const list = groups.get(lesson.signature) ?? [];
      list.push(lesson);
      groups.set(lesson.signature, list);
    }
    const next: AdviceRecord[] = [];
    for (const [signature, list] of groups) {
      if (list.length < 2) continue;
      const fails = list.filter((item) => !item.ok);
      const failRate = fails.length / list.length;
      const sample = (failRate >= 0.5 ? fails : list.filter((item) => item.ok)).slice(-2);
      if (!sample.length) continue;
      const evidence = sample.map((item) => item.notes[0] ?? '').filter(Boolean);
      const text = failRate >= 0.5
        ? '同类任务 ' + list.length + ' 次里失败 ' + fails.length + ' 次：先按「' + evidence[0] + '」自查，再动手'
        : '同类任务 ' + list.length + ' 次均较顺：沿用「' + evidence[0] + '」的做法';
      next.push({
        id: 'ad-' + signature,
        signature,
        text,
        evidence,
        strength: Math.round(Math.min(1, list.length / 5) * Math.max(failRate, 1 - failRate) * 100) / 100,
        updatedAt: Date.now(),
      });
    }
    // 衰减 + 合并：本轮没提到的建议强度打折，低于阈值的淘汰，避免「老经验」长期压着新情况
    const merged = new Map<string, AdviceRecord>();
    for (const old of advice) merged.set(old.signature, { ...old, strength: Math.round(old.strength * 0.9 * 100) / 100 });
    for (const item of next) merged.set(item.signature, item);
    advice = [...merged.values()]
      .filter((item) => item.strength >= 0.1)
      .sort((a, b) => b.strength - a.strength)
      .slice(0, MAX_ADVICE);
    mkdirSync(dir, { recursive: true });
    writeFileSync(adviceFile, JSON.stringify(advice, null, 2), 'utf8');
    return advice;
  }

  return {
    record(outcome) {
      const lesson: LessonRecord = {
        signature: signatureOf(outcome),
        platform: outcome.platform,
        intent: outcome.intent,
        ok: outcome.ok,
        notes: notesOf(outcome),
        at: Date.now(),
      };
      lessons.push(lesson);
      mkdirSync(dir, { recursive: true });
      appendFileSync(lessonFile, JSON.stringify(lesson) + '\n', 'utf8');
      return { ...lesson };
    },
    learn,
    advise: (signature, limit = 2) => advice.filter((item) => item.signature === signature).slice(0, limit),
    lessons: () => [...lessons],
    all: () => [...advice],
  };
}