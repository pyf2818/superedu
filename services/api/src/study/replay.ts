/**
 * 任务事件回放：读 `.data/frames.jsonl`（内核在任务提交时开始的落盘订阅）。
 * 兜底顺序：frames.jsonl → 内存事件日志（服务未重启时可用）→ 明确返回空并说明原因。
 * 不在这里「补造」事件：读不到就如实说明读不到。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentEvent } from '../../../../packages/sdk/src/index.ts';

export interface ReplayFrame {
  seq: number;
  at: number;
  event: AgentEvent;
}

export interface ReplayResult {
  frames: ReplayFrame[];
  source: 'frames.jsonl' | 'memory' | 'none';
  note: string;
  truncated: boolean;
}

interface FrameLine {
  at?: number;
  record?: { taskId?: string; seq?: number; at?: number; event?: AgentEvent };
}

const MAX_FRAMES = 3000;

export function readPersistedFrames(workspaceRoot: string, taskId: string): ReplayFrame[] | undefined {
  const file = join(workspaceRoot, '.data', 'frames.jsonl');
  if (!existsSync(file)) return undefined;
  let raw = '';
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
  const frames: ReplayFrame[] = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let parsed: FrameLine;
    try {
      parsed = JSON.parse(line) as FrameLine;
    } catch {
      continue;
    }
    const rec = parsed.record;
    if (!rec || rec.taskId !== taskId || !rec.event || typeof rec.seq !== 'number') continue;
    frames.push({ seq: rec.seq, at: rec.at ?? parsed.at ?? 0, event: rec.event });
  }
  if (!frames.length) return undefined;
  frames.sort((a, b) => a.seq - b.seq);
  return frames;
}

export function buildReplay(
  workspaceRoot: string,
  taskId: string,
  memory: { seq: number; event: AgentEvent }[],
): ReplayResult {
  const persisted = readPersistedFrames(workspaceRoot, taskId);
  const source: ReplayResult['source'] = persisted ? 'frames.jsonl' : memory.length ? 'memory' : 'none';
  const all = persisted ?? memory.map((f) => ({ seq: f.seq, at: 0, event: f.event }));
  const truncated = all.length > MAX_FRAMES;
  const frames = truncated ? all.slice(-MAX_FRAMES) : all;
  const note = source === 'frames.jsonl'
    ? '回放来自落盘的事件帧（frames.jsonl）。'
    : source === 'memory'
      ? '本任务的帧未落盘（可能是升级前的历史任务），回放来自当前进程的内存事件日志，服务重启后会消失。'
      : '没有找到该任务的事件帧：请确认任务是否由本工作区创建。';
  return { frames, source, note, truncated };
}