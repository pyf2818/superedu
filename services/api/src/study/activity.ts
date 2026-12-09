/**
 * 助学对话活动读取：学习报告里的「对话次数」必须来自真实任务记录，不能前端自报。
 * 数据源是内核的 JSONL 追加日志（`.data/tasks.jsonl` 的 submitted 记录）；读不到就返回 available=false 并在报告里注明。
 * 「对话知识点分布」用题库知识点词典匹配窗口内的提问文本（见 study/topics.ts）：只做匹配，不做模型推断。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dayKey, emptyWindow } from '../practice/days.ts';
import { emptyTopics, matchTopics, type TopicDistribution, type TopicPrompt } from './topics.ts';

export interface TutorActivity {
  /** 助学对话提问总次数（全量历史，按 platform=study 的提交记录计） */
  questions: number;
  /** 最近窗口内每日提问次数 */
  days: { date: string; count: number }[];
  available: boolean;
  /** 最近窗口内提问的知识点分布（词典匹配；读不到文本时 textAvailable=false） */
  topics: TopicDistribution;
}

interface SubmittedRecord {
  at?: number;
  record?: {
    taskId?: string;
    event?: string;
    input?: {
      platform?: string;
      prompt?: string;
      intent?: string;
      user?: { id?: string };
    };
  };
}

export function readTutorActivity(
  workspaceRoot: string,
  userId: string,
  windowDays: number,
  points: readonly string[] = [],
  now = Date.now(),
): TutorActivity {
  const days = emptyWindow(windowDays, now).map((d) => ({ date: d.date, count: d.count }));
  const file = join(workspaceRoot, '.data', 'tasks.jsonl');
  if (!existsSync(file)) return { questions: 0, days, available: false, topics: emptyTopics() };

  let raw = '';
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return { questions: 0, days, available: false, topics: emptyTopics() };
  }

  const since = now - windowDays * 86400000;
  const buckets = new Map<string, number>();
  const prompts: TopicPrompt[] = [];
  let questions = 0;

  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let parsed: SubmittedRecord;
    try {
      parsed = JSON.parse(line) as SubmittedRecord;
    } catch {
      continue;
    }
    const rec = parsed.record;
    if (!rec || rec.event !== 'submitted') continue;
    const input = rec.input;
    if (input?.platform !== 'study') continue;
    if (input?.user?.id !== userId) continue;

    const at = parsed.at ?? 0;
    questions += 1;
    const key = dayKey(at);
    buckets.set(key, (buckets.get(key) ?? 0) + 1);

    // 只把窗口内的提问送去做关注点统计：老问题不代表现在的卡点
    if (at < since) continue;
    const text = [input?.intent ?? '', input?.prompt ?? ''].join(' ').trim();
    if (text) prompts.push({ at, text });
  }

  return {
    questions,
    days: days.map((d) => ({ date: d.date, count: buckets.get(d.date) ?? 0 })),
    available: true,
    topics: matchTopics(prompts, points),
  };
}