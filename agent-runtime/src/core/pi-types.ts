/**
 * pi 内核移植层的类型契约。
 * 逐项对齐上游 `earendil-works/pi` 的 `packages/agent/src/types.ts`（快照 commit b7a6be8，2026-12-09）：
 * AgentMessage→PiMessage、AgentTool→PiTool、AgentEvent→PiEvent、AgentLoopConfig→PiLoopConfig、
 * BeforeToolCallResult/AfterToolCallResult 保持同名同义（包括 block/reason/terminate 与逐字段覆盖语义）。
 */

export type PiRole = 'system' | 'user' | 'assistant' | 'toolResult';

export interface PiToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface PiMessage {
  role: PiRole;
  content: string;
  timestamp: number;
  /** assistant 专用：本轮发起的工具调用 */
  toolCalls?: PiToolCall[];
  /** toolResult 专用：回填给哪个调用 */
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
}

export interface PiToolResult {
  content: string;
  /** 一批工具全部置 true 时，本批执行完即收束，不再多问模型一轮 */
  terminate?: boolean;
}

export interface PiTool {
  name: string;
  description: string;
  execute(args: Record<string, unknown>, signal?: AbortSignal): Promise<PiToolResult>;
  /** 参数兜底修正（对应上游 AgentTool.prepareArguments） */
  prepareArguments?: (args: Record<string, unknown>) => Record<string, unknown>;
}

export interface PiContext {
  systemPrompt: string;
  messages: PiMessage[];
  tools: PiTool[];
}

/** 对齐上游 BeforeToolCallResult：block 拦下执行，reason 作为错误结果文本，terminate 参与批次收束 */
export interface PiBeforeToolCallResult {
  block?: boolean;
  reason?: string;
  terminate?: boolean;
}

/** 对齐上游 AfterToolCallResult：逐字段覆盖，未提供的保持原值 */
export interface PiAfterToolCallResult {
  content?: string;
  isError?: boolean;
  terminate?: boolean;
}

export interface PiBeforeToolCallContext {
  assistantMessage: PiMessage;
  toolCall: PiToolCall;
  context: PiContext;
}

export interface PiAfterToolCallContext {
  assistantMessage: PiMessage;
  toolCall: PiToolCall;
  result: PiToolResult;
  isError: boolean;
  context: PiContext;
}

export type PiStreamEvent = { type: 'delta'; text: string } | { type: 'tool_call'; call: PiToolCall };

export type PiStreamFn = (context: PiContext, signal?: AbortSignal) => AsyncIterable<PiStreamEvent>;

export type PiEvent =
  | { type: 'agent_start' }
  | { type: 'agent_end'; messages: PiMessage[] }
  | { type: 'turn_start' }
  | { type: 'turn_end'; message: PiMessage; toolResults: PiMessage[] }
  | { type: 'message_start'; message: PiMessage }
  | { type: 'message_update'; message: PiMessage; delta: string }
  | { type: 'message_end'; message: PiMessage }
  | { type: 'tool_execution_start'; toolCallId: string; toolName: string; args: Record<string, unknown> }
  | { type: 'tool_execution_update'; toolCallId: string; toolName: string; partialResult: string }
  | { type: 'tool_execution_end'; toolCallId: string; toolName: string; result: string; isError: boolean; durationMs?: number };

export type PiEventSink = (event: PiEvent) => Promise<void> | void;

export interface PiNextTurnSnapshot {
  context?: PiContext;
  messages?: PiMessage[];
  model?: string;
}

export interface PiLoopConfig {
  tools: PiTool[];
  streamFn: PiStreamFn;
  /** 本仓新增的硬缰绳：轮数上限（上游由外层 max_steps 控制，内核本身不设限） */
  maxTurns?: number;
  beforeToolCall?: (context: PiBeforeToolCallContext, signal?: AbortSignal) => Promise<PiBeforeToolCallResult | undefined> | PiBeforeToolCallResult | undefined;
  afterToolCall?: (context: PiAfterToolCallContext, signal?: AbortSignal) => Promise<PiAfterToolCallResult | undefined> | PiAfterToolCallResult | undefined;
  /** 只改「发给模型的那份」：压缩、检索注入都走这里，会话原文不动 */
  transformContext?: (messages: PiMessage[], signal?: AbortSignal) => Promise<PiMessage[]>;
  /** 轮与轮之间：压缩后换上下文、切模型 */
  prepareNextTurn?: (snapshot: PiNextTurnSnapshot) => Promise<PiNextTurnSnapshot | void> | PiNextTurnSnapshot | void;
  /** 插话：agent 干活期间用户又说了话，工具跑完即插入 */
  getSteeringMessages?: () => Promise<PiMessage[]> | PiMessage[];
  /** 追加：agent 想停时还有活，再续一轮 */
  getFollowUpMessages?: () => Promise<PiMessage[]> | PiMessage[];
}