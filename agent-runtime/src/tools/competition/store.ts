/** 赛事数据存储：全部落在 workspace/.data/competition，纯 JSON，便于审计和人工修正 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Attachment, AwardItem, RawSource, TimelineNode } from './extract.ts';
import { decodeEntities } from './crawl.ts';

export interface CollectRecord {
  sourceId: string;
  at: string;
  status: 'ok' | 'failed';
  error?: string;
  nodes: number;
}

/** 定时巡检配置与运行概况：只存配置与结果，不存调度器实例（重启后按配置重新启动） */
export interface WatchConfig {
  enabled: boolean;
  /** 巡检间隔（小时），1–168 */
  intervalHours: number;
  /** 是否同时下载附件（规程 PDF 等） */
  withFiles: boolean;
  lastTriggeredAt?: string;
  lastResult?: { at: string; okSources: number; failedSources: number; addedNodes: number; addedAwards?: number; error?: string };
}

export interface CompetitionState {
  sources: RawSource[];
  nodes: TimelineNode[];
  attachments: Attachment[];
  awards: AwardItem[];
  runs: CollectRecord[];
  lastRunAt?: string;
  watch?: WatchConfig;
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
  if (!existsSync(path)) return { sources: [], nodes: [], attachments: [], awards: [], runs: [] };
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<CompetitionState>;
    return {
      sources: raw.sources ?? [],
      nodes: (raw.nodes ?? []).map((n) => ({ ...n, title: decodeEntities(n.title ?? ''), evidence: typeof n.evidence === 'string' ? decodeEntities(n.evidence) : n.evidence })),
      attachments: raw.attachments ?? [],
      awards: Array.isArray(raw.awards) ? raw.awards : [],
      runs: raw.runs ?? [],
      ...(raw.lastRunAt ? { lastRunAt: raw.lastRunAt } : {}),
      ...(raw.watch ? { watch: raw.watch } : {}),
    };
  } catch {
    return { sources: [], nodes: [], attachments: [], awards: [], runs: [] };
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

/** 每个源最近一次抓到的完整正文单独落文件：不进 state.json，避免把状态文件撑大 */
export function sourceTextPath(root: string, sourceId: string): string {
  const dir = join(compDir(root), 'sources');
  mkdirSync(dir, { recursive: true });
  return join(dir, sourceId.replace(/[^\w-]/g, '_') + '.txt');
}

export function readSourceText(root: string, sourceId: string): string {
  const path = sourceTextPath(root, sourceId);
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}
