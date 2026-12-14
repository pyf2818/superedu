/**
 * 桥接层：把协议层的 Agent / Cron 接到本仓真实任务内核（Runtime.submit）。
 * 原则：只做「翻译 + 等待 + 归因」，不伪造结果；拿不到终态就如实报超时。
 */
import type { SubagentRequest, SubagentResult } from './types.ts';
import type { ProtocolContext } from './types.ts';
import { createCronScheduler, type CronRunner, type CronScheduler } from './scheduler.ts';

const TERMINAL = new Set(['completed', 'failed', 'cancelled']);

export interface RuntimeTaskView {
  status: string;
  summary?: string;
  artifacts?: Array<{ type?: string; title?: string; status?: string }>;
}

/** 只依赖 Runtime 的两个方法，避免 bridges 反向依赖 index.ts 造成循环 */
export interface RuntimeLike {
  submit(input: unknown): { taskId: string };
  get(taskId: string): RuntimeTaskView | undefined;
}

export interface BridgeOptions {
  runtime: RuntimeLike;
  /** 由调用方给出平台/用户/沙箱等上下文，桥接层不猜这些值 */
  pollMs?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

function sleeper(options: BridgeOptions): (ms: number) => Promise<void> {
  return options.sleep ?? ((ms) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }));
}

async function waitTerminal(options: BridgeOptions, taskId: string): Promise<RuntimeTaskView | undefined> {
  const pollMs = options.pollMs ?? 500;
  const timeoutMs = options.timeoutMs ?? 10 * 60_000;
  const sleep = sleeper(options);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const view = options.runtime.get(taskId);
    if (view && TERMINAL.has(view.status)) return view;
    if (Date.now() >= deadline) return view;
    await sleep(pollMs);
  }
}

function artifactNote(view: RuntimeTaskView | undefined): string {
  const titles = (view?.artifacts ?? []).map((a) => a.title).filter((t): t is string => Boolean(t));
  return titles.length ? '｜产物：' + titles.join('、') : '';
}

export interface SubagentBridgeOptions extends BridgeOptions {
  /** 必须返回完整 TaskInput（平台、用户、沙箱、知识库都来自真实调用上下文） */
  input(req: SubagentRequest): Record<string, unknown>;
  /** true 时立即返回 async_launched，结果用 TaskOutput 取 */
  background?: boolean;
}

export function createRuntimeSubagentRunner(options: SubagentBridgeOptions): (req: SubagentRequest) => Promise<SubagentResult> {
  return async (req: SubagentRequest): Promise<SubagentResult> => {
    const base = options.input(req);
    const { taskId } = options.runtime.submit({ ...base, prompt: req.prompt });
    if (options.background) {
      return { agentId: taskId, status: 'async_launched' };
    }
    const view = await waitTerminal(options, taskId);
    if (!view) return { agentId: taskId, status: 'failed', result: '子任务未找到：' + taskId };
    const completed = view.status === 'completed';
    if (!TERMINAL.has(view.status)) {
      return { agentId: taskId, status: 'failed', result: '超时未完成（当前状态：' + view.status + '）：' + (view.summary ?? '') + artifactNote(view) };
    }
    const head = view.summary ?? '子任务状态：' + view.status;
    return {
      agentId: taskId,
      status: completed ? 'completed' : 'failed',
      result: head + artifactNote(view),
    };
  };
}

export interface CronBridgeOptions extends BridgeOptions {
  /** 定时任务的 prompt 就是提交内容；上下文由调用方按周期给定 */
  input(prompt: string): Record<string, unknown>;
}

export function createRuntimeCronRunner(options: CronBridgeOptions): CronRunner {
  return async (prompt: string) => {
    const { taskId } = options.runtime.submit({ ...options.input(prompt), prompt });
    const view = await waitTerminal(options, taskId);
    if (!view) return { ok: false, detail: '定时任务未找到：' + taskId };
    const detail = (view.summary ?? '状态：' + view.status) + artifactNote(view);
    return { ok: view.status === 'completed', detail };
  };
}

export interface WiringOptions extends BridgeOptions {
  /** Agent 工具提交时的任务上下文 */
  subagentInput(req: SubagentRequest): Record<string, unknown>;
  /** 定时任务提交时的任务上下文 */
  cronInput(prompt: string): Record<string, unknown>;
  background?: boolean;
  intervalMs?: number;
  maxPerTick?: number;
}

export interface ProtocolWiring {
  /** 直接赋给 ctx.deps 的字段 */
  deps: { runSubagent: (req: SubagentRequest) => Promise<SubagentResult> };
  scheduler: CronScheduler;
}

/** 一行装配：Agent → Runtime、Cron → 调度器。调用方仍需自己决定何时 start()/stop() */
export function createProtocolWiring(ctx: ProtocolContext, options: WiringOptions): ProtocolWiring {
  const runSubagent = createRuntimeSubagentRunner({
    runtime: options.runtime,
    input: options.subagentInput,
    background: options.background,
    pollMs: options.pollMs,
    timeoutMs: options.timeoutMs,
    sleep: options.sleep,
  });
  const cronRun = createRuntimeCronRunner({
    runtime: options.runtime,
    input: options.cronInput,
    pollMs: options.pollMs,
    timeoutMs: options.timeoutMs,
    sleep: options.sleep,
  });
  const scheduler = createCronScheduler({
    ctx,
    run: cronRun,
    intervalMs: options.intervalMs,
    maxPerTick: options.maxPerTick,
  });
  return { deps: { runSubagent }, scheduler };
}