/** 赛事数据存储：全部落在 workspace/.data/competition，纯 JSON，便于审计和人工修正 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Attachment, RawSource, TimelineNode } from './extract.ts';

export interface CollectRecord {
  sourceId: string;
  at: string;
  status: 'ok' | 'failed';
  error?: string;
  nodes: number;
}

export interface CompetitionState {
  sources: RawSource[];
  nodes: TimelineNode[];
  attachments: Attachment[];
  runs: CollectRecord[];
  lastRunAt?: string;
}

export function compDir(root: string): string {
  const dir = join(root, '.data', 'competition');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function statePath(root: string): string {
  return join(compDir(root), 'state.json');
}

export function readState(root: string): CompetitionState {
  const path = statePath(root);
  if (!existsSync(path)) return { sources: [], nodes: [], attachments: [], runs: [] };
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<CompetitionState>;
    return {
      sources: raw.sources ?? [],
      nodes: raw.nodes ?? [],
      attachments: raw.attachments ?? [],
      runs: raw.runs ?? [],
      ...(raw.lastRunAt ? { lastRunAt: raw.lastRunAt } : {}),
    };
  } catch {
    return { sources: [], nodes: [], attachments: [], runs: [] };
  }
}

export function writeState(root: string, state: CompetitionState): void {
  writeFileSync(statePath(root), JSON.stringify(state, null, 2), 'utf8');
}

/** 时间线排序：有 ISO 日期的按日期升序在前，只有月日的排后并保留原文日期 */
export function sortNodes(nodes: TimelineNode[]): TimelineNode[] {
  return [...nodes].sort((a, b) => {
    if (a.date && b.date) return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
    if (a.date) return -1;
    if (b.date) return 1;
    return 0;
  });
}
