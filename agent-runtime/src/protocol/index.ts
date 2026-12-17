/**
 * 协议注册表：42 个 Claude Code 对齐工具在这里汇总。
 * 与旧内核的接法是「适配」而不是「替换」——内核仍然只认 ToolSpec，协议层负责把真实协议翻译过去。
 */
import type { ToolContext, ToolResult as KernelToolResult } from '../core/types.ts';
import type { ProtocolContext, ProtocolDeps, Tool, PermissionResult } from './types.ts';
import { findToolByName, toolMatchesName } from './types.ts';
import { schemaErrorText, summarize, validateInput } from './schema.ts';
import { promptParameters } from './schema.ts';
import { setToolSpace, setToolRunner } from './tool-space.ts';
import { stateFor } from './state.ts';
import type { ToolSpec } from '../tools/types.ts';
import { readTool, globTool } from './tools/file-read.ts';
import { writeTool, editTool, notebookEditTool } from './tools/file-write.ts';
import { grepTool } from './tools/grep.ts';
import { bashTool, powerShellTool, sleepTool, replTool } from './tools/shell.ts';
import { webFetchTool, webSearchTool } from './tools/web.ts';
import { todoWriteTool, taskCreateTool, taskGetTool, taskUpdateTool, taskListTool } from './tools/tasks.ts';
import { taskOutputTool, taskStopTool, agentTool, skillTool } from './tools/task-runtime.ts';
import { sendMessageTool, teamCreateTool, teamDeleteTool, sendUserMessageTool } from './tools/collab.ts';
import { askUserQuestionTool, enterPlanModeTool, exitPlanModeTool, configTool, structuredOutputTool, toolSearchTool } from './tools/interaction.ts';
import { enterWorktreeTool, exitWorktreeTool } from './tools/workspace.ts';
import { cronCreateTool, cronDeleteTool, cronListTool, remoteTriggerTool } from './tools/schedule.ts';
import { listMcpResourcesTool, readMcpResourceTool, lspTool, createMcpAuthTool, createMcpTool } from './tools/mcp.ts';

/** 42 个工具：与泄漏源码 tools.ts 的 getAllBaseTools 一一对应 */
export const ALL_TOOLS: readonly Tool[] = [
  readTool,
  writeTool,
  editTool,
  globTool,
  grepTool,
  notebookEditTool,
  bashTool,
  powerShellTool,
  sleepTool,
  replTool,
  webFetchTool,
  webSearchTool,
  todoWriteTool,
  taskCreateTool,
  taskGetTool,
  taskUpdateTool,
  taskListTool,
  taskOutputTool,
  taskStopTool,
  agentTool,
  skillTool,
  sendMessageTool,
  teamCreateTool,
  teamDeleteTool,
  sendUserMessageTool,
  askUserQuestionTool,
  enterPlanModeTool,
  exitPlanModeTool,
  configTool,
  structuredOutputTool,
  toolSearchTool,
  enterWorktreeTool,
  exitWorktreeTool,
  cronCreateTool,
  cronDeleteTool,
  cronListTool,
  remoteTriggerTool,
  listMcpResourcesTool,
  readMcpResourceTool,
  lspTool,
  createMcpTool('server', 'tool', { type: 'object', additionalProperties: true }, 'MCP 工具模板（运行时由 server 自描述替换）'),
  createMcpAuthTool('server'),
];

setToolSpace(() => [...ALL_TOOLS, ...dynamicTools]);
setToolRunner(async (name, args, ctx) => {
  const out = await runProtocolTool(name, args, ctx);
  return { data: out.data };
});

/** 动态工具（MCP 服务自描述出来的工具）不在内置 42 个里，单独登记后同样走统一执行入口 */
const dynamicTools: Tool[] = [];

export function registerProtocolTools(tools: readonly Tool[]): void {
  for (const tool of tools) {
    if (!findToolByName(dynamicTools, tool.name)) dynamicTools.push(tool);
  }
}

export function unregisterProtocolTools(names: readonly string[]): void {
  for (let i = dynamicTools.length - 1; i >= 0; i -= 1) {
    const tool = dynamicTools[i];
    if (tool && names.some((n) => toolMatchesName(tool, n))) dynamicTools.splice(i, 1);
  }
}

export function protocolToolCount(): number {
  return ALL_TOOLS.length + dynamicTools.length;
}

export interface ProtocolPermission {
  mode: 'default' | 'plan' | 'bypass';
  /** 整体禁用的工具名（支持别名与 mcp__server 前缀） */
  denyTools?: string[];
}

let globalDeps: ProtocolDeps = {};

export function setProtocolDeps(deps: ProtocolDeps): void {
  globalDeps = { ...globalDeps, ...deps };
}

export function protocolDeps(): ProtocolDeps {
  return globalDeps;
}

export function createProtocolContext(options: {
  workspaceRoot: string;
  deps?: ProtocolDeps;
  agentId?: string;
  taskId?: string;
  permissionMode?: 'default' | 'plan' | 'bypass';
  state?: ProtocolContext['state'];
  /** 内层工具调用执行器（REPL 等容器工具经它过审批门禁） */
  innerToolRunner?: ProtocolContext['innerToolRunner'];
}): ProtocolContext {
  return {
    workspaceRoot: options.workspaceRoot,
    state: options.state ?? stateFor(options.workspaceRoot),
    deps: { ...globalDeps, ...(options.deps ?? {}) },
    agentId: options.agentId,
    taskId: options.taskId,
    permissionMode: options.permissionMode ?? 'default',
    innerToolRunner: options.innerToolRunner,
  };
}

/** 与源码 filterToolsByDenyRules 对齐：命中整条禁用规则的工具不出现在模型可见列表里 */
export function filterToolsByDenyRules<T extends { name: string; aliases?: string[] }>(tools: readonly T[], permission: ProtocolPermission): T[] {
  const deny = permission.denyTools ?? [];
  if (!deny.length) return [...tools];
  return tools.filter((tool) => {
    return !deny.some((rule) => {
      if (rule.endsWith('__*')) return tool.name.startsWith(rule.slice(0, -1));
      if (rule.startsWith('mcp__') && !rule.includes('__', 5)) return tool.name.startsWith(rule + '__');
      return toolMatchesName(tool, rule);
    });
  });
}

export function getTools(permission: ProtocolPermission = { mode: 'default' }): Tool[] {
  return filterToolsByDenyRules(
    [...ALL_TOOLS, ...dynamicTools].filter((tool) => tool.isEnabled()),
    permission,
  );
}

/** 内置 + MCP 工具合并：按名字去重，内置优先（与源码 uniqBy 顺序语义一致） */
export function assembleToolPool(permission: ProtocolPermission, mcpTools: readonly Tool[]): Tool[] {
  const merged: Tool[] = [];
  const seen = new Set<string>();
  for (const tool of [...getTools(permission), ...filterToolsByDenyRules(mcpTools, permission)]) {
    if (seen.has(tool.name)) continue;
    seen.add(tool.name);
    merged.push(tool);
  }
  return merged;
}

export class ProtocolToolError extends Error {
  readonly code: 'unknown_tool' | 'invalid_input' | 'denied' | 'needs_approval' | 'call_failed';

  constructor(
    message: string,
    code: 'unknown_tool' | 'invalid_input' | 'denied' | 'needs_approval' | 'call_failed',
  ) {
    super(message);
    this.name = 'ProtocolToolError';
    this.code = code;
  }
}

/** 统一执行入口：校验 → 权限 → 调用。任何一步失败都抛出带 code 的错误，不返回伪造成功 */
export async function runProtocolTool(name: string, args: Record<string, unknown>, ctx: ProtocolContext): Promise<{ data: unknown; tool: Tool }> {
  const tool = findToolByName(getTools({ mode: ctx.permissionMode }), name) ?? findToolByName([...ALL_TOOLS, ...dynamicTools], name);
  if (!tool) throw new ProtocolToolError('未知工具：' + name, 'unknown_tool');
  const validated = validateInput(tool.inputSchema, args);
  if (!validated.ok) throw new ProtocolToolError('参数校验失败：' + schemaErrorText(validated.errors), 'invalid_input');
  if (tool.validateInput) {
    const custom = await tool.validateInput(validated.value, ctx);
    if (!custom.result) throw new ProtocolToolError(custom.message, 'invalid_input');
  }
  const decision: PermissionResult = tool.checkPermissions ? await tool.checkPermissions(validated.value, ctx) : { behavior: 'allow' };
  if (decision.behavior === 'deny') throw new ProtocolToolError('已拒绝：' + (decision.message ?? tool.name), 'denied');
  if (decision.behavior === 'ask' && ctx.permissionMode !== 'bypass') {
    throw new ProtocolToolError('需要人工确认：' + (decision.message ?? tool.name), 'needs_approval');
  }
  const input = decision.updatedInput ?? validated.value;
  try {
    const result = await tool.call(input, ctx);
    return { data: result.data, tool };
  } catch (err) {
    throw new ProtocolToolError(err instanceof Error ? err.message : String(err), 'call_failed');
  }
}

/** 协议工具 → 旧内核 ToolSpec：名字保持不变，参数从 JSON Schema 反推，执行走统一入口 */
export function toKernelSpec(tool: Tool, deps?: ProtocolDeps): ToolSpec {
  return {
    name: tool.name,
    description: typeof tool.description({}) === 'string' ? String(tool.description({})) : tool.name,
    parameters: promptParameters(tool.inputSchema),
    async handler(args, ctx: ToolContext): Promise<KernelToolResult> {
      // 把内核注入的内层执行器（REPL 等容器工具过审批门禁用）带进协议上下文
      const protocolCtx = createProtocolContext({ workspaceRoot: ctx.workspace.root, deps, agentId: ctx.user.id, taskId: ctx.taskId, innerToolRunner: ctx.innerToolRunner });
      try {
        const out = await runProtocolTool(tool.name, args, protocolCtx);
        return { ok: true, digest: summarize(out.data), data: out.data };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { ok: false, digest: message, error: err instanceof ProtocolToolError ? err.code : 'tool_error' };
      }
    },
  };
}

export function protocolSpecs(deps?: ProtocolDeps): ToolSpec[] {
  return ALL_TOOLS.map((tool) => toKernelSpec(tool, deps));
}

export function protocolDescriptor(): string {
  return ALL_TOOLS.map((tool) => '- ' + tool.name + (tool.aliases.length ? '（别名 ' + tool.aliases.join('/') + '）' : '') + ' — ' + tool.searchHint).join('\n');
}

// 调度与内核桥接：CronCreate 只登记，真正到点执行靠 scheduler；Agent 靠 bridges 接到 Runtime
export { createCronScheduler, type CronScheduler, type CronRunner, type CronSchedulerOptions } from './scheduler.ts';
export {
  createRuntimeSubagentRunner, createRuntimeCronRunner, createProtocolWiring,
  type RuntimeLike, type RuntimeTaskView, type BridgeOptions, type SubagentBridgeOptions, type CronBridgeOptions,
  type WiringOptions, type ProtocolWiring,
} from './bridges.ts';
export type { SubagentRequest, SubagentResult } from './types.ts';