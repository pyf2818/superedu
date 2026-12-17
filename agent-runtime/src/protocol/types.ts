/**
 * Claude Code 工具协议：把「一个工具应该长什么样」固定下来。
 * 与上层内核解耦——协议层只描述能力边界（schema / 只读性 / 并发性 / 破坏性 / 权限），
 * 具体执行由 tools/*.ts 提供，内核只通过 ProtocolRegistry 消费。
 */
import type { SessionState } from './state.ts';

export type JsonType = 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';

/** 只支持协议用到的 JSON Schema 子集，够表达真实工具参数，不引第三方依赖 */
export interface JsonSchema {
  type?: JsonType;
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: readonly string[];
  additionalProperties?: boolean;
  items?: JsonSchema;
  enum?: readonly string[];
  const?: unknown;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  minLength?: number;
  pattern?: string;
  format?: 'url';
  oneOf?: readonly JsonSchema[];
  anyOf?: readonly JsonSchema[];
}

export type ValidationResult = { result: true } | { result: false; message: string; errorCode: number };

/** 与 Claude Code 一致：allow / deny / ask / passthrough 四种裁决 */
export interface PermissionResult {
  behavior: 'allow' | 'deny' | 'ask' | 'passthrough';
  message?: string;
  updatedInput?: Record<string, unknown>;
}

export interface QuestionOption {
  label: string;
  description: string;
}

export interface Question {
  question: string;
  header: string;
  options: QuestionOption[];
  multiSelect?: boolean;
}

export interface SearchHit {
  title: string;
  url: string;
}

export interface SubagentRequest {
  description: string;
  prompt: string;
  subagentType?: string;
  model?: 'sonnet' | 'opus' | 'haiku';
  name?: string;
  teamName?: string;
  isolation?: 'worktree' | 'remote';
  cwd?: string;
}

export interface SubagentResult {
  agentId: string;
  status: 'completed' | 'async_launched' | 'failed';
  result?: string;
  outputFile?: string;
}

/** 技能来源：本地 SKILL.md 目录 + 名字 */
export interface SkillSource {
  name: string;
  description: string;
  dir: string;
  allowedTools?: string[];
  model?: string;
  body: string;
}

/** MCP / LSP / 检索 / 子智能体都通过注入依赖接入：没有注入就明确报「未接线」，不假装成功 */
export interface McpResource {
  uri: string;
  name: string;
  mimeType?: string;
  description?: string;
  server: string;
}

export interface McpClientLike {
  listResources(server?: string): Promise<McpResource[]>;
  readResource(server: string, uri: string): Promise<Array<{ uri: string; mimeType?: string; text?: string; blobSavedTo?: string }>>;
  listServers(): Promise<string[]>;
  callTool(server: string, tool: string, args: Record<string, unknown>): Promise<string>;
  authUrl?(server: string): Promise<string | undefined>;
}

export interface LspClientLike {
  request(operation: string, filePath: string, line: number, character: number): Promise<{ text: string; resultCount?: number; fileCount?: number }>;
}

export interface ProtocolDeps {
  /** 子智能体执行器：注入后 Agent 工具才是真的在跑子任务 */
  runSubagent?: (req: SubagentRequest) => Promise<SubagentResult>;
  /** 技能来源：默认从工作区 skills/ 目录读取 */
  skills?: SkillSource[];
  mcp?: McpClientLike;
  lsp?: LspClientLike;
  /** 交互通道：没有它 AskUserQuestion 明确失败，不伪造答案 */
  ask?: (questions: Question[], taskId?: string) => Promise<Record<string, string>>;
  /** 检索通道：注入后 WebSearch 才可用 */
  search?: (req: { query: string; allowed?: string[]; blocked?: string[]; limit: number }) => Promise<SearchHit[]>;
  /** 远程触发器网关 */
  triggers?: { baseUrl: string; token?: string };
  signal?: AbortSignal;
  now?: () => number;
}

export interface ProtocolContext {
  workspaceRoot: string;
  state: SessionState;
  deps: ProtocolDeps;
  agentId?: string;
  /** 当前任务号：交互类工具（AskUserQuestion）要按任务找挂起中的问题 */
  taskId?: string;
  permissionMode: 'default' | 'plan' | 'bypass';
  /** 内层工具调用执行器：由内核执行路径注入（结构化类型，避免协议层反向依赖内核实现）。
   * REPL 的 tools.call 优先走它，让内层调用绕不开风险分级与审批门禁 */
  innerToolRunner?: InnerToolRunner;
}

/** 内层工具调用返回形状：与内核 ToolResult 的核心字段对齐，协议层不引内核实现 */
export interface InnerToolRunnerResult {
  ok: boolean;
  digest: string;
  data?: unknown;
  error?: string;
}

export type InnerToolRunner = (name: string, args: Record<string, unknown>) => Promise<InnerToolRunnerResult>;

export interface ToolResult<T = unknown> {
  data: T;
  /** 需要回灌给模型的附加消息（例如计划模式提示） */
  note?: string;
}

export interface ToolBehaviorInput {
  [key: string]: unknown;
}

/** 工具定义：字段名与 Claude Code 的 Tool 形状保持一致，便于逐条对照 */
export interface ToolDef<I extends JsonSchema = JsonSchema> {
  name: string;
  aliases?: string[];
  searchHint?: string;
  inputSchema: I;
  outputSchema?: JsonSchema;
  description(input: Record<string, unknown>): string | Promise<string>;
  prompt?(): string | Promise<string>;
  call(args: Record<string, unknown>, ctx: ProtocolContext): Promise<ToolResult>;
  isEnabled?(): boolean;
  isReadOnly?(input: Record<string, unknown>): boolean;
  isConcurrencySafe?(input: Record<string, unknown>): boolean;
  isDestructive?(input: Record<string, unknown>): boolean;
  isOpenWorld?(input: Record<string, unknown>): boolean;
  requiresUserInteraction?(): boolean;
  interruptBehavior?(): 'cancel' | 'block';
  validateInput?(args: Record<string, unknown>, ctx: ProtocolContext): Promise<ValidationResult>;
  checkPermissions?(args: Record<string, unknown>, ctx: ProtocolContext): Promise<PermissionResult>;
  toAutoClassifierInput?(input: Record<string, unknown>): unknown;
  userFacingName?(input: Record<string, unknown>): string;
  getToolUseSummary?(input: Record<string, unknown>): string | null;
  maxResultSizeChars?: number;
  strict?: boolean;
  shouldDefer?: boolean;
  alwaysLoad?: boolean;
  isMcp?: boolean;
}

export interface Tool<I extends JsonSchema = JsonSchema> extends Required<Pick<ToolDef<I>, 'isEnabled' | 'isReadOnly' | 'isConcurrencySafe' | 'isDestructive' | 'interruptBehavior'>> {
  name: string;
  aliases: string[];
  searchHint: string;
  inputSchema: I;
  outputSchema?: JsonSchema;
  description(input: Record<string, unknown>): string | Promise<string>;
  prompt(): string | Promise<string>;
  call(args: Record<string, unknown>, ctx: ProtocolContext): Promise<ToolResult>;
  isOpenWorld(input: Record<string, unknown>): boolean;
  requiresUserInteraction(): boolean;
  validateInput?(args: Record<string, unknown>, ctx: ProtocolContext): Promise<ValidationResult>;
  checkPermissions?(args: Record<string, unknown>, ctx: ProtocolContext): Promise<PermissionResult>;
  toAutoClassifierInput(input: Record<string, unknown>): unknown;
  userFacingName(input: Record<string, unknown>): string;
  getToolUseSummary(input: Record<string, unknown>): string | null;
  maxResultSizeChars: number;
  strict: boolean;
  shouldDefer: boolean;
  alwaysLoad: boolean;
  isMcp: boolean;
}

/** 与源码 buildTool 对齐的默认值：并发不安全 / 非只读 / 非破坏性 / 允许（交给统一权限层裁决） */
export function buildTool<I extends JsonSchema>(def: ToolDef<I>): Tool<I> {
  const tool: Tool<I> = {
    ...def,
    aliases: def.aliases ?? [],
    searchHint: def.searchHint ?? '',
    isEnabled: def.isEnabled ?? (() => true),
    isReadOnly: def.isReadOnly ?? (() => false),
    isConcurrencySafe: def.isConcurrencySafe ?? (() => false),
    isDestructive: def.isDestructive ?? (() => false),
    isOpenWorld: def.isOpenWorld ?? (() => false),
    requiresUserInteraction: def.requiresUserInteraction ?? (() => false),
    interruptBehavior: def.interruptBehavior ?? (() => 'block'),
    prompt: def.prompt ?? (async () => def.name),
    toAutoClassifierInput: def.toAutoClassifierInput ?? (() => ''),
    userFacingName: def.userFacingName ?? (() => def.name),
    getToolUseSummary: def.getToolUseSummary ?? (() => null),
    maxResultSizeChars: def.maxResultSizeChars ?? 100_000,
    strict: def.strict ?? false,
    shouldDefer: def.shouldDefer ?? false,
    alwaysLoad: def.alwaysLoad ?? false,
    isMcp: def.isMcp ?? false,
  };
  return tool;
}

export function toolMatchesName(tool: { name: string; aliases?: string[] }, name: string): boolean {
  return tool.name === name || (tool.aliases ?? []).includes(name);
}

export function findToolByName<T extends { name: string; aliases?: string[] }>(tools: readonly T[], name: string): T | undefined {
  return tools.find((tool) => toolMatchesName(tool, name));
}