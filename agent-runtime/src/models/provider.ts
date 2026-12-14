/** 模型接入契约：任何模型（本地/云端）只要实现 ModelProvider 即可挂载到能力位。产品不自带任何内置模型。 */
export type Capability = 'reasoning.long' | 'code.generation' | 'doc.office' | 'fast.chat';
export type ProviderKind = 'local' | 'remote';

export type ReasoningEffort = 'low' | 'medium' | 'high';

export interface ModelToolCall { id: string; name: string; args: Record<string, unknown> }

export type ModelChunk =
  | { type: 'delta'; text: string }
  /** 思考链增量：与正文分开，避免把推理混进答案；DeepSeek 思考模式要求逐轮回传 */
  | { type: 'reasoning'; text: string }
  | { type: 'tool_call'; call: ModelToolCall }
  | { type: 'done'; reason: 'stop' | 'tool_calls' | 'error'; message?: string };

export interface ModelMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  name?: string;
  toolCallId?: string;
  toolCalls?: ModelToolCall[];
  /** 上一轮的思考链原文：DeepSeek 思考模式带 tools 时要求逐轮原样回传，否则 400 */
  reasoning?: string;
}

export interface ToolBrief { name: string; description: string; parameters: string }

export interface ModelRequest {
  capability: Capability;
  messages: ModelMessage[];
  tools: ToolBrief[];
  maxOutputTokens?: number;
  reasoningEffort?: ReasoningEffort;
  signal?: AbortSignal;
}

export interface ModelProvider {
  id: string;
  label: string;
  kind: ProviderKind;
  capabilities: Capability[];
  available(): boolean;
  stream(req: ModelRequest): AsyncIterable<ModelChunk>;
}

export interface ProviderInfo { id: string; label: string; kind: ProviderKind; capabilities: Capability[]; available: boolean }

export const ALL_CAPABILITIES: Capability[] = ['reasoning.long', 'code.generation', 'doc.office', 'fast.chat'];

export function parseCapabilities(raw: string | undefined): Capability[] {
  if (!raw) return [...ALL_CAPABILITIES];
  const parts = raw.split(',').map((s) => s.trim()) as Capability[];
  const list = parts.filter((c) => (ALL_CAPABILITIES as string[]).includes(c));
  return list.length ? list : [...ALL_CAPABILITIES];
}