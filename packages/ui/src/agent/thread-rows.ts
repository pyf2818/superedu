/**
 * 展示行组装：把投影行里的连续工具调用收成一组「执行过程」，
 * 工具之间的流式正文收成「思考过程」，按轮分组渲染在 AgentThread.vue。
 */
import type { ToolRow, TranscriptRow } from './transcript.ts';

export interface FlowRow { kind: 'flow'; key: string; tools: ToolRow[]; running: boolean; tail: boolean }
export interface ThinkRow { kind: 'think'; key: string; text: string }
export type DisplayRow = Exclude<TranscriptRow, ToolRow> | FlowRow | ThinkRow;

export interface RoundGroup { round: number; tools: ToolRow[]; parallel: number }

export function groupByRound(tools: ToolRow[]): RoundGroup[] {
  const map = new Map<number, ToolRow[]>();
  for (const tool of tools) {
    const bucket = map.get(tool.round) ?? [];
    bucket.push(tool);
    map.set(tool.round, bucket);
  }
  return [...map.entries()].map(([round, ts]) => ({ round, tools: ts, parallel: ts.length }));
}

/** FlowRow 与裸工具列表都能按轮分组：执行过程收纳块与工具轨迹共用一套切法 */
export function roundGroups(flow: FlowRow): RoundGroup[] {
  return groupByRound(flow.tools);
}

export function groupFlows(list: TranscriptRow[]): DisplayRow[] {
  const out: DisplayRow[] = [];
  let buf: ToolRow[] = [];
  let think: string[] = [];
  const flush = (): void => {
    const head = buf[0];
    if (!head) return;
    const text = think.join('\n\n').trim();
    // 工具之间的正文：模型边做边说的话，收纳进「思考过程」，不抢正文版面
    if (text) out.push({ kind: 'think', key: 'think-' + head.key, text });
    out.push({ kind: 'flow', key: 'flow-' + head.key, tools: buf, running: buf.some((t) => t.status === 'running'), tail: false });
    buf = [];
    think = [];
  };
  for (const row of list) {
    if (row.kind === 'tool') { buf.push(row); continue; }
    if (row.kind === 'assistant' && buf.length && row.streaming) { think.push(row.text); continue; }
    flush();
    out.push(row);
  }
  flush();
  const last = out[out.length - 1];
  if (last && last.kind === 'flow') out[out.length - 1] = { ...last, tail: true };
  return out;
}
