/**
 * 会话状态：TodoWrite / Task* / Cron / Team / PlanMode / Worktree 都需要一块真实可查的存储，
 * 否则这些工具只是「返回一句成功」的假实现。状态按工作区根隔离，进程内共享，可落盘的关键项显式落盘。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize, relative, resolve } from 'node:path';
import type { ProtocolContext } from './types.ts';

export type TodoStatus = 'pending' | 'in_progress' | 'completed';

export interface TodoItem {
  content: string;
  status: TodoStatus;
  activeForm: string;
}

export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'failed' | 'stopped' | 'async_launched';

export interface TaskRecord {
  id: string;
  subject: string;
  description: string;
  activeForm?: string;
  status: TaskStatus;
  owner?: string;
  blocks: string[];
  blockedBy: string[];
  metadata: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
  /** 后台执行结果（Bash 后台任务 / 异步子智能体都写这里） */
  output: string;
  exitCode?: number | null;
  type: 'task' | 'local_bash' | 'local_agent' | 'powershell';
  prompt?: string;
  command?: string;
}

export interface CronEntry {
  id: string;
  cron: string;
  prompt: string;
  recurring: boolean;
  durable: boolean;
  humanSchedule: string;
  createdAt: number;
  nextRunAt: number;
  /** 上次触发时间与结果：调度器写入，CronList 可回看 */
  lastRunAt?: number;
  lastStatus?: 'ok' | 'failed';
  runs?: number;
}

export interface CronRunRecord {
  cronId: string;
  at: number;
  ok: boolean;
  detail: string;
}

export interface TeamMember {
  agentId: string;
  name: string;
  role: string;
}

export interface TeamRecord {
  name: string;
  description?: string;
  agentType?: string;
  leadAgentId: string;
  members: TeamMember[];
  filePath: string;
}

export interface WorktreeRecord {
  name: string;
  path: string;
  branch?: string;
  originalCwd: string;
  createdAt: number;
}

export interface MessageRecord {
  from: string;
  to: string;
  summary?: string;
  message: string;
  at: number;
}

export interface PlanRecord {
  content: string;
  filePath: string;
  updatedAt: number;
}

export interface SessionState {
  todos: Map<string, TodoItem[]>;
  tasks: Map<string, TaskRecord>;
  plans: Map<string, PlanRecord>;
  cron: Map<string, CronEntry>;
  teams: Map<string, TeamRecord>;
  worktrees: Map<string, WorktreeRecord>;
  messages: MessageRecord[];
  cronRuns: CronRunRecord[];
  config: Map<string, unknown>;
  structured: unknown;
  counter: number;
}

const STATES = new Map<string, SessionState>();

export function createSessionState(): SessionState {
  return {
    todos: new Map(),
    tasks: new Map(),
    plans: new Map(),
    cron: new Map(),
    teams: new Map(),
    worktrees: new Map(),
    messages: [],
    cronRuns: [],
    config: new Map(),
    structured: undefined,
    counter: 0,
  };
}

/** 同一工作区共享一份状态：子智能体与主线程看到的任务列表必须是同一个 */
export function stateFor(root: string): SessionState {
  const key = resolve(root);
  let state = STATES.get(key);
  if (!state) {
    state = createSessionState();
    STATES.set(key, state);
  }
  return state;
}

export function resetState(root: string): void {
  STATES.delete(resolve(root));
}

export function nextId(state: SessionState, prefix: string): string {
  state.counter += 1;
  return prefix + '-' + String(state.counter).padStart(4, '0');
}

const WORKSPACE_AGENT_DIR = '.agent';

export function agentDir(ctx: ProtocolContext): string {
  const dir = join(ctx.workspaceRoot, WORKSPACE_AGENT_DIR);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** 计划文件：ExitPlanMode 的 plan 必须能被人再打开，所以落到 .agent/plans/ */
export function planFilePath(ctx: ProtocolContext, key: string): string {
  const dir = join(agentDir(ctx), 'plans');
  mkdirSync(dir, { recursive: true });
  return join(dir, (key || 'plan').replace(/[^\w.-]+/g, '_') + '.md');
}

export function configPath(ctx: ProtocolContext): string {
  return join(agentDir(ctx), 'config.json');
}

export function readConfig(ctx: ProtocolContext): Record<string, unknown> {
  const file = configPath(ctx);
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function writeConfig(ctx: ProtocolContext, next: Record<string, unknown>): void {
  mkdirSync(dirname(configPath(ctx)), { recursive: true });
  writeFileSync(configPath(ctx), JSON.stringify(next, null, 2), 'utf8');
}

export function cronFilePath(ctx: ProtocolContext): string {
  return join(agentDir(ctx), 'scheduled_tasks.json');
}

export function loadDurableCron(ctx: ProtocolContext): CronEntry[] {
  const file = cronFilePath(ctx);
  if (!existsSync(file)) return [];
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as CronEntry[];
  } catch {
    return [];
  }
}

export function saveDurableCron(ctx: ProtocolContext, entries: CronEntry[]): void {
  mkdirSync(dirname(cronFilePath(ctx)), { recursive: true });
  writeFileSync(cronFilePath(ctx), JSON.stringify(entries, null, 2), 'utf8');
}

/** 路径守卫：所有文件类工具都必须经过它，越界直接拒绝（不做「尽力而为」） */
export function resolveInside(root: string, target: string): string {
  const abs = isAbsolute(target) ? normalize(target) : resolve(root, target);
  const rel = relative(resolve(root), abs);
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('路径越界，已拒绝：' + target);
  return abs;
}

export function relPath(root: string, abs: string): string {
  return relative(resolve(root), abs).replace(/\\/g, '/');
}

export function now(ctx: ProtocolContext): number {
  return ctx.deps.now ? ctx.deps.now() : Date.now();
}