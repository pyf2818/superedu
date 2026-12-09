/**
 * 学习报告聚合：只汇总真实记录（练习 attempts + 后端任务日志），没有数据就如实为 0。
 * 禁止在这里做「趋势外推」「达标率估算」之类没有数据支撑的加工。
 */
import type { StudyReport } from '../../../../packages/sdk/src/index.ts';
import type { TutorActivity } from '../study/activity.ts';
import { dayKey, emptyWindow } from './days.ts';
import type { PracticeState } from './store.ts';

export interface ReportInput {
  state: PracticeState;
  studentId: string;
  tutor: TutorActivity;
  windowDays?: number;
  now?: number;
}

function pct(correct: number, total: number): number {
  return total > 0 ? Math.round((correct / total) * 100) : 0;
}

export function buildStudentReport(input: ReportInput): StudyReport {
  const now = input.now ?? Date.now();
  const windowDays = input.windowDays ?? 14;
  const { state, studentId } = input;

  const questionById = new Map(state.questions.map((q) => [q.id, q]));
  const attempts = state.attempts
    .filter((a) => a.studentId === studentId)
    .sort((a, b) => a.createdAt - b.createdAt);

  const kp = new Map<string, { total: number; correct: number }>();
  const days = emptyWindow(windowDays, now).map((d) => ({ date: d.date, attempts: 0, questions: 0, correct: 0 }));
  const dayIndex = new Map(days.map((d) => [d.date, d]));
  let questions = 0;
  let correct = 0;

  for (const attempt of attempts) {
    questions += attempt.total;
    correct += attempt.correctCount;
    const bucket = dayIndex.get(dayKey(attempt.createdAt));
    if (bucket) {
      bucket.attempts += 1;
      bucket.questions += attempt.total;
      bucket.correct += attempt.correctCount;
    }
    for (const item of attempt.items) {
      const q = questionById.get(item.questionId);
      if (!q) continue;
      const entry = kp.get(q.knowledgePoint) ?? { total: 0, correct: 0 };
      entry.total += 1;
      if (item.correct) entry.correct += 1;
      kp.set(q.knowledgePoint, entry);
    }
  }

  const knowledge = [...kp.entries()]
    .map(([point, v]) => ({ point, total: v.total, correct: v.correct, accuracy: pct(v.correct, v.total) }))
    .sort((a, b) => a.accuracy - b.accuracy || a.point.localeCompare(b.point, 'zh-Hans-CN'));

  const mine = state.wrongs.filter((w) => w.studentId === studentId);
  const open = mine.filter((w) => !w.resolvedAt);
  const byPointMap = new Map<string, number>();
  for (const w of open) {
    const q = questionById.get(w.questionId);
    if (!q) continue;
    byPointMap.set(q.knowledgePoint, (byPointMap.get(q.knowledgePoint) ?? 0) + 1);
  }
  const byPoint = [...byPointMap.entries()]
    .map(([point, count]) => ({ point, count }))
    .sort((a, b) => b.count - a.count);

  const t = input.tutor.topics;
  const topicNote = !input.tutor.available
    ? '本次未读到后端任务日志：对话知识点分布保持为空，不做估算。'
    : !t.textAvailable
      ? '后端任务记录里没有可匹配的提问文本：对话知识点分布保持为空，不做推断。'
      : '对话知识点分布按题库知识点词典匹配最近 ' + windowDays + ' 天的提问文本（不是模型推断）：'
        + t.prompts + ' 条提问参与匹配，命中 ' + t.topics.length + ' 个知识点，' + t.unclassified + ' 条未归类。';

  const gapNote = t.textAvailable && t.topics.length === 0
    ? '参与匹配的提问都没有对上题库知识点：说明题库里暂缺这些主题的题目，可以在题库补充该知识点的题后再看这份分布。'
    : '';

  const notes = [
    '练习指标来自你本人提交的练习记录：共 ' + attempts.length + ' 次作答。',
    input.tutor.available
      ? '对话次数来自后端任务记录，只统计助学对话（platform=study）的提问。'
      : '本次未读到后端任务日志：对话次数显示为 0，不做估算。',
    topicNote,
    ...(gapNote ? [gapNote] : []),
    '知识点匹配规则：知识点去空白、全角转半角后按包含判断，并按「的/与/和/及/中」拆出核心词一起匹配（问「队列」也能对上「栈与队列的基本特性」）；长度不足 2 字的词条与过泛片段（应用/定义等）不参与；一条提问可命中多个知识点，所以各知识点次数之和可能大于提问条数。',
    '没有记录的指标显示为 0 或「—」，报告不做趋势外推。',
  ];

  return {
    generatedAt: now,
    studentId,
    practice: {
      setsAttempted: new Set(attempts.map((a) => a.setId)).size,
      attempts: attempts.length,
      questions,
      correct,
      accuracy: questions > 0 ? pct(correct, questions) : null,
    },
    knowledge,
    wrong: { open: open.length, resolved: mine.length - open.length, byPoint },
    activity: days,
    tutor: { questions: input.tutor.questions, days: input.tutor.days, topics: input.tutor.topics },
    notes,
  };
}