/**
 * 成本与用量：只统计真实产生的记录（frames.jsonl 的事件帧 + tasks.jsonl 的提交记录）。
 * 口径必须诚实：
 *  - 「输出字符数」是模型输出文本的字符数，用来近似输出规模，**不是 token 计费数**；
 *  - 没有落盘帧的历史任务不参与工具/输出统计，只在任务计数里保留；
 *  - 不做「按单价折算金额」——没有真实账单数据时折算出来的钱数是编的。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dayKey, emptyWindow } from '../practice/days.ts';

export interface UsageReport {
  generatedAt: number;
  windowDays: number;
  tasks: { total: number; byPlatform: { platform: string; count: number }[] };
  output: { chars: number };
  tools: { calls: number; failed: number; avgLatencyMs: number; byTool: { tool: string; calls: number; avgLatencyMs: number }[] };
  daily: { date: string; tasks: number; toolCalls: number; outputChars: number }[];
  notes: string[];
}

interface SubmittedLine { at?: number; record?: { event?: string; input?: { platform?: string } } }
interface FrameLine { at?: number; record?: { taskId?: string; at?: number; event?: Record<string, unknown> } }

function readLines(file: string): string[] {
  if (!existsSync(file)) return [];
  try {
    return readFileSync(file, 'utf8').split('\n').filter((l) => l.trim().length > 0);
  } catch {
    return [];
  }
}

export function buildUsageReport(workspaceRoot: string, windowDays: number, now = Date.now()): UsageReport {
  const since = now - windowDays * 86400000;
  const dataDir = join(workspaceRoot, '.data');

  let submitted = 0;
  let framesAvailable = false;
  const platformCount = new Map<string, number>();
  for (const line of readLines(join(dataDir, 'tasks.jsonl'))) {
    let parsed: SubmittedLine;
    try {
      parsed = JSON.parse(line) as SubmittedLine;
    } catch {
      continue;
    }
    if (parsed.record?.event !== 'submitted') continue;
    if ((parsed.at ?? 0) < since) continue;
    submitted += 1;
    const platform = parsed.record.input?.platform ?? 'unknown';
    platformCount.set(platform, (platformCount.get(platform) ?? 0) + 1);
  }

  const daily = emptyWindow(windowDays, now).map((d) => ({ date: d.date, tasks: 0, toolCalls: 0, outputChars: 0 }));
  const dayIndex = new Map(daily.map((d) => [d.date, d]));
  const toolCount = new Map<string, { calls: number; latencySum: number }>();
  let calls = 0;
  let failed = 0;
  let latencySum = 0;
  let latencyCount = 0;
  let outputChars = 0;

  for (const line of readLines(join(dataDir, 'frames.jsonl'))) {
    let parsed: FrameLine;
    try {
      parsed = JSON.parse(line) as FrameLine;
    } catch {
      continue;
    }
    const rec = parsed.record;
    if (!rec || !rec.event) continue;
    framesAvailable = true;
    const at = rec.at ?? parsed.at ?? 0;
    if (at < since) continue;
    const bucket = dayIndex.get(dayKey(at));
    const event = rec.event as { type?: string; delta?: string; tool?: string; status?: string; latencyMs?: number };
    if (event.type === 'token') {
      const len = (event.delta ?? '').length;
      outputChars += len;
      if (bucket) bucket.outputChars += len;
    }
    if (event.type === 'tool.start') {
      calls += 1;
      if (bucket) bucket.toolCalls += 1;
      const tool = event.tool ?? 'unknown';
      const entry = toolCount.get(tool) ?? { calls: 0, latencySum: 0 };
      entry.calls += 1;
      toolCount.set(tool, entry);
    }
    if (event.type === 'tool.end') {
      if (event.status === 'error') failed += 1;
      if (typeof event.latencyMs === 'number') {
        latencySum += event.latencyMs;
        latencyCount += 1;
        const tool = event.tool ?? 'unknown';
        const entry = toolCount.get(tool) ?? { calls: 0, latencySum: 0 };
        entry.latencySum += event.latencyMs;
        toolCount.set(tool, entry);
      }
    }
  }

  const notes = [
    '任务数来自后端提交记录（tasks.jsonl），按提交时间落在 ' + windowDays + ' 天窗口内统计。',
    '工具调用与输出规模来自事件帧落盘日志（frames.jsonl）。',
    '「输出字符数」是模型输出文本的字符数，用于观察规模，不是 token 计费数，也不做金额折算。',
    framesAvailable
      ? '已读取到落盘事件帧；升级前提交的历史任务可能没有帧，因此不计入工具与输出统计。'
      : '当前还没有落盘事件帧（frames.jsonl 不存在或无匹配记录）：工具与输出统计为 0。',
  ];

  return {
    generatedAt: now,
    windowDays,
    tasks: {
      total: submitted,
      byPlatform: [...platformCount.entries()].map(([platform, count]) => ({ platform, count })).sort((a, b) => b.count - a.count),
    },
    output: { chars: outputChars },
    tools: {
      calls,
      failed,
      avgLatencyMs: latencyCount ? Math.round(latencySum / latencyCount) : 0,
      byTool: [...toolCount.entries()]
        .map(([tool, v]) => ({ tool, calls: v.calls, avgLatencyMs: v.calls ? Math.round(v.latencySum / v.calls) : 0 }))
        .sort((a, b) => b.calls - a.calls),
    },
    daily,
    notes,
  };
}