/** TaskOutput / TaskStop / Agent / Skill：后台任务读取与终止、子智能体委派、技能调用 */
import { existsSync, readFileSync } from 'node:fs';
import { loadSkills } from '../../tools/skills-store.ts';
import { join } from 'node:path';
import type { JsonSchema, ProtocolContext, Tool } from '../types.ts';
import { buildTool } from '../types.ts';
import { nextId, now } from '../state.ts';

const TERMINAL = new Set(['completed', 'failed', 'stopped']);

function taskOutputText(ctx: ProtocolContext, taskId: string): string {
  const task = ctx.state.tasks.get(taskId);
  if (!task) return '';
  if (task.output) return task.output;
  const logPath = join(ctx.workspaceRoot, '.agent', 'background', taskId + '.log');
  if (existsSync(logPath)) return readFileSync(logPath, 'utf8');
  return '';
}

export const TaskOutputSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['task_id'],
  properties: {
    task_id: { type: 'string', description: '任务 ID' },
    block: { type: 'boolean', default: true, description: '是否等到结束' },
    timeout: { type: 'number', minimum: 0, maximum: 600000, default: 30000, description: '最长等待毫秒数' },
  },
};

export const taskOutputTool: Tool<JsonSchema> = buildTool({
  name: 'TaskOutput',
  aliases: ['AgentOutputTool', 'BashOutputTool'],
  searchHint: 'read output/logs from a background task',
  inputSchema: TaskOutputSchema,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  description: () => '读取后台任务的状态与输出',
  async prompt() {
    return 'block=true 时最多等 timeout 毫秒；超时返回 retrieval_status=timeout，可再次轮询。';
  },
  async call(args, ctx) {
    const id = String(args.task_id);
    const block = args.block !== false;
    const timeout = typeof args.timeout === 'number' ? args.timeout : 30_000;
    const deadline = Date.now() + timeout;
    for (;;) {
      const task = ctx.state.tasks.get(id);
      if (!task) return { data: { retrieval_status: 'not_ready', task: null, note: '任务不存在：' + id } };
      if (TERMINAL.has(task.status) || !block || Date.now() >= deadline) {
        const status = TERMINAL.has(task.status) ? 'success' : 'timeout';
        return {
          data: {
            retrieval_status: status,
            task: {
              task_id: task.id,
              task_type: task.type,
              status: task.status,
              description: task.description,
              output: taskOutputText(ctx, id),
              exitCode: task.exitCode ?? null,
              prompt: task.prompt,
              result: task.output,
            },
          },
        };
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 150));
    }
  },
});

export const TaskStopSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    task_id: { type: 'string', description: '要终止的后台任务 ID' },
    shell_id: { type: 'string', description: '已废弃：请用 task_id' },
  },
};

export const taskStopTool: Tool<JsonSchema> = buildTool({
  name: 'TaskStop',
  aliases: ['KillShell'],
  searchHint: 'kill a running background task',
  inputSchema: TaskStopSchema,
  shouldDefer: true,
  isConcurrencySafe: () => true,
  isDestructive: () => true,
  description: () => '终止正在运行的后台任务',
  async call(args, ctx) {
    const id = String(args.task_id ?? args.shell_id ?? '');
    const task = ctx.state.tasks.get(id);
    if (!task) throw new Error('任务不存在：' + id);
    const pid = typeof task.metadata.pid === 'number' ? task.metadata.pid : undefined;
    let killed = false;
    if (pid) {
      try {
        process.kill(pid);
        killed = true;
      } catch {
        killed = false;
      }
    }
    task.status = 'stopped';
    task.updatedAt = now(ctx);
    return {
      data: {
        message: killed ? '已终止进程 ' + pid : '已标记为停止（进程可能已自然退出）',
        task_id: task.id,
        task_type: task.type,
        command: task.command,
      },
    };
  },
});

export const AgentSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['description', 'prompt'],
  properties: {
    description: { type: 'string', description: '3-5 词的短描述' },
    prompt: { type: 'string', description: '交给子智能体的任务' },
    subagent_type: { type: 'string', description: '子智能体类型' },
    model: { type: 'string', enum: ['sonnet', 'opus', 'haiku'], description: '模型覆盖' },
    run_in_background: { type: 'boolean', description: '后台执行，完成后再取结果' },
    name: { type: 'string', description: '命名后可用 SendMessage 联系' },
    team_name: { type: 'string', description: '所属团队' },
    mode: { type: 'string', enum: ['default', 'plan', 'bypass'], description: '子智能体权限模式' },
    isolation: { type: 'string', enum: ['worktree', 'remote'], description: '隔离方式' },
    cwd: { type: 'string', description: '子智能体工作目录（绝对路径）' },
  },
};

export const agentTool: Tool<JsonSchema> = buildTool({
  name: 'Agent',
  searchHint: 'delegate work to a subagent',
  inputSchema: AgentSchema,
  isOpenWorld: () => true,
  description: () => '把一段独立任务委派给子智能体执行',
  async prompt() {
    return '子智能体有独立上下文与工具集，只回传结论。需要并行或隔离时用它，而不是自己一口气做完。';
  },
  async call(args, ctx) {
    const runner = ctx.deps.runSubagent;
    if (!runner) throw new Error('子智能体执行器未接线：请注入 deps.runSubagent（否则不会伪造子任务结果）');
    const result = await runner({
      description: String(args.description),
      prompt: String(args.prompt),
      subagentType: typeof args.subagent_type === 'string' ? args.subagent_type : undefined,
      model: args.model as 'sonnet' | 'opus' | 'haiku' | undefined,
      name: typeof args.name === 'string' ? args.name : undefined,
      teamName: typeof args.team_name === 'string' ? args.team_name : undefined,
      isolation: args.isolation as 'worktree' | 'remote' | undefined,
      cwd: typeof args.cwd === 'string' ? args.cwd : undefined,
    });
    if (result.status === 'async_launched') {
      const stamp = now(ctx);
      ctx.state.tasks.set(result.agentId, {
        id: result.agentId,
        subject: String(args.description),
        description: String(args.prompt),
        status: 'async_launched',
        blocks: [],
        blockedBy: [],
        metadata: {},
        createdAt: stamp,
        updatedAt: stamp,
        output: '',
        type: 'local_agent',
        prompt: String(args.prompt),
      });
    }
    return { data: { status: result.status, agentId: result.agentId, result: result.result, outputFile: result.outputFile } };
  },
});

export const SkillSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['skill'],
  properties: {
    skill: { type: 'string', description: '技能名，如 commit / review-pr / pdf' },
    args: { type: 'string', description: '可选参数' },
  },
};

export const skillTool: Tool<JsonSchema> = buildTool({
  name: 'Skill',
  searchHint: 'invoke a slash-command skill',
  inputSchema: SkillSchema,
  description: () => '调用已装载的技能（SKILL.md 驱动的做法与检查项）',
  async prompt() {
    return '技能是「现成的做法」，调用后按其正文执行；没有该技能会明确报错并列出可用技能。';
  },
  async call(args, ctx) {
    const name = String(args.skill).replace(/^\//, '');
    const skills = ctx.deps.skills?.length ? ctx.deps.skills : loadSkills(ctx.workspaceRoot);
    const hit = skills.find((s) => s.name === name || s.name.endsWith('/' + name));
    if (!hit) throw new Error('技能不存在：' + name + '；可用技能：' + (skills.map((s) => s.name).join(', ') || '(未装载)'));
    const body = args.args ? hit.body + '\n\n[参数] ' + String(args.args) : hit.body;
    return {
      data: {
        success: true,
        commandName: hit.name,
        status: 'inline',
        allowedTools: (hit as { allowedTools?: string[] }).allowedTools,
        model: (hit as { model?: string }).model,
        result: body.slice(0, 8_000),
        description: hit.description,
      },
    };
  },
  toAutoClassifierInput(input) {
    return String(input.skill ?? '');
  },
});

export function newAgentId(ctx: ProtocolContext): string {
  return nextId(ctx.state, 'agent');
}