/**
 * 五层上下文压缩管线（对标 Claude Code / Codex Auto-Compaction）：
 *   1. Offload：超长工具输出落盘到 .tasks/offload/，上下文只留路径与摘要
 *   2. Prune：裁剪早期已消化工具的冗余细节，保留最近几轮原文
 *   3. Structured Summary：超出预算 75% 时提炼固定结构状态摘要
 *   4. Checkpoint：外部主循环在每步落盘，压缩前后可恢复
 *   5. Circuit Breaker：同一工具连续报错 3 次自动熔断并提示换路
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ModelMessage } from '../models/provider.ts';

const OFFLOAD_THRESHOLD = 1500;
const RECENT_KEEP = 6;

export interface CompactOutcome {
  messages: ModelMessage[];
  compacted: boolean;
  beforeTokens: number;
  afterTokens: number;
}

export function estimateMsgTokens(messages: ModelMessage[]): number {
  let sum = 0;
  for (const m of messages) {
    sum += Math.ceil((m.content?.length ?? 0) / 1.6);
    if (m.toolCalls?.length) sum += Math.ceil(JSON.stringify(m.toolCalls).length / 1.8);
  }
  return sum;
}

/** Layer 1：长工具结果落盘，防止单次搜索/读取把上下文撑爆 */
export function offloadToolOutput(workspaceTasksDir: string, taskId: string, seq: number, text: string): string {
  if (text.length <= OFFLOAD_THRESHOLD) return text;
  try {
    const dir = join(workspaceTasksDir, 'offload');
    mkdirSync(dir, { recursive: true });
    const file = taskId + '-' + seq + '.txt';
    const abs = join(dir, file);
    writeFileSync(abs, text, 'utf8');
    return text.slice(0, 900) + '\n…[输出过长已落盘至 ' + abs + '，共 ' + text.length + ' 字符；如需原文请用 fs.read 查看]';
  } catch {
    return text.slice(0, OFFLOAD_THRESHOLD) + '…（已截断）';
  }
}

/** Layer 2 + 3：剪枝旧工具响应 + 结构化提炼，保留最近窗口与关键 toolCalls 配对完整性 */
export function compactHistory(history: ModelMessage[], maxTokens: number, summaryNotes: string[]): CompactOutcome {
  const before = estimateMsgTokens(history);
  if (before <= maxTokens * 0.75 || history.length <= RECENT_KEEP) {
    return { messages: history, compacted: false, beforeTokens: before, afterTokens: before };
  }

  const cutoff = Math.max(0, history.length - RECENT_KEEP);
  // 向后微调边界，避免把 assistant(toolCalls) 与其对应的 tool 消息切开导致协议错误
  let split = cutoff;
  while (split < history.length && history[split]?.role === 'tool') split += 1;

  const older = history.slice(0, split);
  const recent = history.slice(split);

  const facts: string[] = [...summaryNotes];
  for (const msg of older) {
    if (msg.role === 'user') facts.push('用户指令：' + msg.content.slice(0, 120));
    else if (msg.role === 'assistant' && msg.content.trim()) facts.push('进展：' + msg.content.replace(/\s+/g, ' ').slice(0, 140));
    else if (msg.role === 'tool' && msg.content.startsWith('未执行：')) facts.push('受限动作：' + msg.content.slice(0, 100));
  }

  const digest = [
    '【上下文自动压缩摘要（已保留近期 ' + recent.length + ' 条原始消息）】',
    ...facts.slice(-8).map((line) => '- ' + line),
  ].join('\n');

  const compacted: ModelMessage[] = [{ role: 'user', content: digest }, ...recent];
  const after = estimateMsgTokens(compacted);
  return { messages: compacted, compacted: true, beforeTokens: before, afterTokens: after };
}

/** Layer 5：熔断跟踪器——同工具连续报错达到阈值立即阻止继续空转 */
export class FailureBreaker {
  private readonly counts = new Map<string, number>();
  private readonly limit: number;

  constructor(limit = 3) {
    this.limit = limit;
  }

  record(toolName: string, ok: boolean): boolean {
    if (ok) {
      this.counts.delete(toolName);
      return false;
    }
    const next = (this.counts.get(toolName) ?? 0) + 1;
    this.counts.set(toolName, next);
    return next >= this.limit;
  }

  tripped(toolName: string): boolean {
    return (this.counts.get(toolName) ?? 0) >= this.limit;
  }
}
