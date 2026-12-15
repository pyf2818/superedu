/**
 * 赛事定时巡检：按配置周期调用既有采集链（collect），把每轮结果汇总到状态里。
 * 设计边界：
 *  - 不另写采集逻辑——抓取/抽取/附件/错误标记都由 agent-runtime 的 collect 负责；
 *  - 失败源的 lastError 由 collect 落在源上，这里只做汇总与通知，绝不编造赛程日期；
 *  - 定时器 unref，不阻塞服务进程退出；测试可注入 collect 替身与时钟。
 */
import { readState, writeState, type WatchConfig } from '../../../../agent-runtime/src/tools/competition/store.ts';
import type { LlmExtract } from '../../../../agent-runtime/src/tools/competition/extract-llm.ts';

export interface CollectResult {
  runs: Array<{ sourceId: string; status: 'ok' | 'failed'; error?: string }>;
  nodes: unknown[];
  attachments: unknown[];
  awards?: unknown[];
}

export type Collector = (root: string, opts: { withFiles?: boolean; extract?: LlmExtract }) => Promise<CollectResult>;

export interface WatchNotice {
  at: string;
  failedSources: Array<{ sourceId: string; error?: string }>;
  addedNodes: number;
}

export interface WatchOptions {
  root: string;
  collect: Collector;
  onNotice?: (notice: WatchNotice) => void;
  /** 测试注入：毫秒；不传则用配置的 intervalHours */
  tickMs?: number;
}

export const DEFAULT_WATCH: WatchConfig = { enabled: false, intervalHours: 24, withFiles: true };

export function readWatch(root: string): WatchConfig {
  return { ...DEFAULT_WATCH, ...(readState(root).watch ?? {}) };
}

/** 更新配置并落盘；间隔钳制在 1–168 小时，防止误配成分钟级轰炸赛事站点 */
export function updateWatch(root: string, patch: Partial<WatchConfig>): WatchConfig {
  const state = readState(root);
  const current = { ...DEFAULT_WATCH, ...(state.watch ?? {}) };
  const next: WatchConfig = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    intervalHours: typeof patch.intervalHours === 'number' && Number.isFinite(patch.intervalHours)
      ? Math.min(168, Math.max(1, Math.round(patch.intervalHours)))
      : current.intervalHours,
    withFiles: typeof patch.withFiles === 'boolean' ? patch.withFiles : current.withFiles,
    ...(current.lastTriggeredAt ? { lastTriggeredAt: current.lastTriggeredAt } : {}),
    ...(current.lastResult ? { lastResult: current.lastResult } : {}),
  };
  state.watch = next;
  writeState(root, state);
  return next;
}

/** 立即跑一轮（供手动触发与定时器共用）；单源失败不影响其他源，结果如实落盘 */
export async function triggerWatch(opts: WatchOptions): Promise<WatchConfig['lastResult']> {
  const config = readWatch(opts.root);
  const at = new Date().toISOString();
  let result: NonNullable<WatchConfig['lastResult']>;
  try {
    const collected = await opts.collect(opts.root, { withFiles: config.withFiles });
    const failedSources = collected.runs.filter((r) => r.status === 'failed');
    result = {
      at,
      okSources: collected.runs.length - failedSources.length,
      failedSources: failedSources.length,
      addedNodes: collected.nodes.length,
      ...(collected.awards ? { addedAwards: collected.awards.length } : {}),
    };
    opts.onNotice?.({
      at,
      failedSources: failedSources.map((r) => ({ sourceId: r.sourceId, error: r.error })),
      addedNodes: collected.nodes.length,
    });
  } catch (err) {
    result = { at, okSources: 0, failedSources: 0, addedNodes: 0, error: err instanceof Error ? err.message : String(err) };
  }
  const state = readState(opts.root);
  state.watch = { ...readWatch(opts.root), lastTriggeredAt: at, lastResult: result };
  writeState(opts.root, state);
  return result;
}

export interface WatchController {
  stop: () => void;
  trigger: () => Promise<WatchConfig['lastResult']>;
  /** 配置变更后重启定时器 */
  restart: () => void;
}

/** 启动定时器；配置里 enabled=false 时不启动，但仍返回可手动触发的控制器 */
export function startWatch(opts: WatchOptions): WatchController {
  let timer: ReturnType<typeof setInterval> | undefined;
  const refresh = (): void => {
    if (timer) clearInterval(timer);
    timer = undefined;
    const config = readWatch(opts.root);
    if (!config.enabled) return;
    const ms = opts.tickMs ?? config.intervalHours * 60 * 60 * 1000;
    timer = setInterval(() => { void triggerWatch(opts); }, ms);
    timer.unref?.();
  };
  refresh();
  return {
    stop: () => { if (timer) clearInterval(timer); timer = undefined; },
    trigger: () => triggerWatch(opts),
    restart: refresh,
  };
}
