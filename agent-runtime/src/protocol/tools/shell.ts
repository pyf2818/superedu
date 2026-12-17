/** Bash / PowerShell / Sleep / REPL：命令执行与等待。命令一律在会话工作区内执行，输出超限落盘并回报路径 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createContext, runInContext } from 'node:vm';
import { join } from 'node:path';
import type { JsonSchema, ProtocolContext, Tool } from '../types.ts';
import { buildTool } from '../types.ts';
import { agentDir, nextId, now } from '../state.ts';
import { classify } from '../../policy/levels.ts';

const DEFAULT_TIMEOUT = 120_000;
const INLINE_LIMIT = 30_000;

export interface RunOutput {
  stdout: string;
  stderr: string;
  exitCode: number;
  interrupted: boolean;
  persistedOutputPath?: string;
  persistedOutputSize?: number;
}

/** 前台执行：超时即杀掉，输出超限落盘。不做「假装跑过」 */
export function runSync(ctx: ProtocolContext, file: string, args: string[], timeoutMs: number, input?: string): RunOutput {
  const result = spawnSync(file, args, {
    cwd: ctx.workspaceRoot,
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
    encoding: 'utf8',
    input,
    windowsHide: true,
  });
  const interrupted = result.error !== undefined && (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT';
  let stdout = result.stdout ?? '';
  let stderr = result.stderr ?? '';
  if (interrupted) stderr += '\n[已超时终止：' + timeoutMs + 'ms]';
  let persistedOutputPath: string | undefined;
  let persistedOutputSize: number | undefined;
  if (stdout.length + stderr.length > INLINE_LIMIT) {
    const dir = join(agentDir(ctx), 'tool-results');
    mkdirSync(dir, { recursive: true });
    persistedOutputPath = join(dir, 'cmd-' + Date.now() + '.log');
    writeFileSync(persistedOutputPath, stdout + '\n' + stderr, 'utf8');
    persistedOutputSize = stdout.length + stderr.length;
    stdout = stdout.slice(0, INLINE_LIMIT);
    stderr = stderr.slice(0, INLINE_LIMIT);
  }
  return { stdout, stderr, exitCode: result.status ?? (interrupted ? 124 : 1), interrupted, persistedOutputPath, persistedOutputSize };
}

function shellOf(): string {
  return process.env.SUPEREDU_SHELL ?? (process.platform === 'win32' ? 'cmd.exe' : '/bin/sh');
}

function shellArgs(command: string): string[] {
  return process.platform === 'win32' ? ['/d', '/s', '/c', command] : ['-lc', command];
}

/** 后台执行：脱离当前调用，输出写日志文件，凭 task_id 用 TaskOutput 取 */
function runBackground(ctx: ProtocolContext, command: string, kind: 'local_bash' | 'powershell'): { taskId: string; logPath: string } {
  const id = nextId(ctx.state, 'bg');
  const dir = join(agentDir(ctx), 'background');
  mkdirSync(dir, { recursive: true });
  const logPath = join(dir, id + '.log');
  const file = kind === 'powershell' ? 'powershell.exe' : shellOf();
  const args = kind === 'powershell' ? ['-NoProfile', '-NonInteractive', '-Command', command] : shellArgs(command);
  const child = spawn(file, args, { cwd: ctx.workspaceRoot, windowsHide: true, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const started = now(ctx);
  ctx.state.tasks.set(id, {
    id,
    subject: command.slice(0, 60),
    description: command,
    status: 'async_launched',
    blocks: [],
    blockedBy: [],
    metadata: { kind, pid: child.pid },
    createdAt: started,
    updatedAt: started,
    output: '',
    type: kind,
    command,
  });
  appendFileSync(logPath, '[start] ' + command + '\n');
  child.stdout?.on('data', (chunk: Buffer) => {
    const task = ctx.state.tasks.get(id);
    if (task) task.output += chunk.toString('utf8');
    appendFileSync(logPath, chunk);
  });
  child.stderr?.on('data', (chunk: Buffer) => appendFileSync(logPath, chunk));
  child.on('exit', (code) => {
    const task = ctx.state.tasks.get(id);
    if (task) {
      task.status = code === 0 ? 'completed' : 'failed';
      task.exitCode = code;
      task.updatedAt = now(ctx);
    }
    appendFileSync(logPath, '\n[exit] ' + String(code) + '\n');
  });
  child.unref();
  return { taskId: id, logPath };
}

export const BashSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['command'],
  properties: {
    command: { type: 'string', description: '要执行的命令' },
    timeout: { type: 'number', description: '超时毫秒数，默认 120000' },
    description: { type: 'string', description: '这条命令在做什么（主动语态，5-10 词）' },
    run_in_background: { type: 'boolean', description: '后台执行，用 TaskOutput 取输出' },
    dangerouslyDisableSandbox: { type: 'boolean', description: '关闭沙箱直接执行（危险，需人工确认）' },
  },
};

function shellTool(name: 'Bash' | 'PowerShell'): Tool<JsonSchema> {
  return buildTool({
    name,
    searchHint: name === 'Bash' ? 'execute shell commands' : 'execute Windows PowerShell commands',
    inputSchema: BashSchema,
    maxResultSizeChars: 30_000,
    strict: true,
    isDestructive: (input) => input.run_in_background !== true,
    description: (input) => (typeof input.description === 'string' && input.description
      ? input.description
      : (name === 'PowerShell' ? '用 PowerShell 在工作区执行命令：' : '用 shell 在工作区执行命令：') + String(input.command ?? '')),
    async prompt() {
      return name === 'Bash'
        ? '命令在会话工作区内执行。长任务用 run_in_background，再用 TaskOutput 读日志。'
        : 'PowerShell 在 Windows 上以 powershell.exe -NoProfile 执行，其余规则与 Bash 相同。';
    },
    async call(args, ctx) {
      const command = String(args.command ?? '');
      if (!command.trim()) throw new Error('命令为空');
      if (args.run_in_background === true) {
        const bg = runBackground(ctx, command, name === 'PowerShell' ? 'powershell' : 'local_bash');
        return { data: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: bg.taskId, logPath: bg.logPath } };
      }
      const timeout = typeof args.timeout === 'number' ? args.timeout : DEFAULT_TIMEOUT;
      const file = name === 'PowerShell' ? 'powershell.exe' : shellOf();
      const argv = name === 'PowerShell' ? ['-NoProfile', '-NonInteractive', '-Command', command] : shellArgs(command);
      const out = runSync(ctx, file, argv, timeout);
      const head = (out.stdout || out.stderr).slice(0, 200).replace(/\s+/g, ' ');
      return {
        data: {
          stdout: out.stdout,
          stderr: out.stderr,
          interrupted: out.interrupted,
          exitCode: out.exitCode,
          ...(out.persistedOutputPath ? { persistedOutputPath: out.persistedOutputPath, persistedOutputSize: out.persistedOutputSize } : {}),
          digest: (out.exitCode === 0 ? 'exit 0' : 'exit ' + out.exitCode) + (head ? '｜' + head : ''),
        },
      };
    },
    getToolUseSummary(input) {
      return typeof input.command === 'string' ? input.command.slice(0, 60) : null;
    },
    toAutoClassifierInput(input) {
      return String(input.command ?? '');
    },
  });
}

export const bashTool = shellTool('Bash');
export const powerShellTool = shellTool('PowerShell');

export const SleepSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['seconds'],
  properties: {
    seconds: { type: 'number', minimum: 0, maximum: 300, description: '等待秒数（0-300）' },
  },
};

export const sleepTool: Tool<JsonSchema> = buildTool({
  name: 'Sleep',
  searchHint: 'pause before polling again',
  inputSchema: SleepSchema,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  description: () => '等待指定秒数后再继续（用于轮询后台任务）',
  async prompt() {
    return '仅在等待后台任务或限速重试时使用，单次不超过 300 秒。';
  },
  async call(args, ctx) {
    const seconds = Math.min(Math.max(Number(args.seconds ?? 0), 0), 300);
    const started = now(ctx);
    await new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000));
    return { data: { sleptSeconds: seconds, elapsedMs: now(ctx) - started } };
  },
});

export const ReplSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['code'],
  properties: {
    code: { type: 'string', description: '要执行的 JavaScript 片段，可通过 tools.call(name, args) 调工具' },
    timeout: { type: 'number', description: '执行超时毫秒数，默认 15000' },
  },
};

export const replTool: Tool<JsonSchema> = buildTool({
  name: 'REPL',
  searchHint: 'run javascript with tool access',
  inputSchema: ReplSchema,
  isDestructive: () => true,
  description: () => '在受限沙箱里执行 JavaScript，可用 tools.call 串联其他工具',
  async prompt() {
    return '只暴露 tools.call / console / 基础内置对象，没有 require、process、fs。适合把多次工具调用合成一次计算。';
  },
  async call(args, ctx) {
    const logs: string[] = [];
    const sandbox = {
      tools: {
        async call(name: string, params?: Record<string, unknown>) {
          const toolArgs = params ?? {};
          // 有注入的内层执行器（内核装进来的，带风险分级 + 审批门禁）优先走它
          if (ctx.innerToolRunner) {
            const result = await ctx.innerToolRunner(name, toolArgs);
            if (!result.ok) throw new Error(result.digest || '内层工具调用被拒绝：' + name);
            return result.data;
          }
          // 没注入时（协议层独立运行）：只放行只读的 L0/L1，更高一级直接拒绝并说明原因
          const { level, reason } = classify(name, toolArgs);
          if (level !== 'L0' && level !== 'L1') {
            throw new Error('内层调用未放行：' + name + ' 为 ' + level + '（' + reason + '），REPL 内未接审批通道，只允许 L0/L1 工具');
          }
          const { callProtocolTool } = await import('../tool-space.ts');
          const result = await callProtocolTool(name, toolArgs, ctx);
          return result.data;
        },
      },
      console: { log: (...items: unknown[]) => logs.push(items.map((i) => String(i)).join(' ')) },
      JSON,
      Math,
      Date,
      Number,
      String,
      Boolean,
      Array,
      Object,
    };
    const context = createContext(sandbox);
    const timeout = typeof args.timeout === 'number' ? args.timeout : 15_000;
    const value = runInContext(String(args.code), context, { timeout });
    return { data: { result: value === undefined ? null : JSON.parse(JSON.stringify(value)) as unknown, logs } };
  },
});

export function tailFile(path: string, maxChars: number): string {
  try {
    const text = readFileSync(path, 'utf8');
    return text.slice(-maxChars);
  } catch {
    return '';
  }
}