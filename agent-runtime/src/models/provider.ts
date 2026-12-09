/** 模型接入契约：任何模型（本地/云端）只要实现 ModelProvider 即可挂载到能力位 */
import type { StepHint } from '../core/types.ts';

export type Capability = 'reasoning.long' | 'code.generation' | 'doc.office' | 'fast.chat';
export type ProviderKind = 'local' | 'remote' | 'scripted';

export interface ModelMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  name?: string;
}

export interface ModelToolCall { id: string; name: string; args: Record<string, unknown> }

export type ModelChunk =
  | { type: 'delta'; text: string }
  | { type: 'tool_call'; call: ModelToolCall }
  | { type: 'done'; reason: 'stop' | 'tool_calls' | 'error'; message?: string };

export interface ToolBrief { name: string; description: string; parameters: string }

export interface ModelRequest {
  capability: Capability;
  messages: ModelMessage[];
  tools: ToolBrief[];
  hint?: StepHint;
  maxOutputTokens?: number;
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
