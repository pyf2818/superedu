/** 工具空间：ToolSearch 需要看到「当前会话里延迟加载的工具」，但工具模块不能反向 import 注册表（会成环），
 *  所以由注册表在初始化时注入一个只读取工具的能力。 */
import type { ProtocolContext, Tool } from './types.ts';

type ToolSource = () => readonly Tool[];

let source: ToolSource = () => [];

export function setToolSpace(next: ToolSource): void {
  source = next;
}

/** REPL 需要一个「能回调任意工具」的入口；由注册表在初始化时注入，避免工具层反向 import 注册表成环 */
type Runner = (name: string, args: Record<string, unknown>, ctx: ProtocolContext) => Promise<{ data: unknown }>;

let runner: Runner | null = null;

export function setToolRunner(next: Runner | null): void {
  runner = next;
}

export async function callProtocolTool(name: string, args: Record<string, unknown>, ctx: ProtocolContext): Promise<{ data: unknown }> {
  if (!runner) throw new Error('工具执行器未接线：请先初始化协议注册表');
  return runner(name, args, ctx);
}

export function currentTools(): readonly Tool[] {
  return source();
}

export interface ToolMatch {
  name: string;
  hint: string;
}

/** 打分：名字命中最高，其次 searchHint，再其次描述；select:<name> 直接选中 */
export function searchToolSpace(query: string, limit: number): ToolMatch[] {
  const tools = currentTools();
  const raw = query.trim();
  const select = raw.toLowerCase().startsWith('select:') ? raw.slice(7).trim() : '';
  if (select) {
    const hit = tools.find((tool) => tool.name.toLowerCase() === select.toLowerCase() || tool.aliases.some((a) => a.toLowerCase() === select.toLowerCase()));
    return hit ? [{ name: hit.name, hint: hit.searchHint }] : [];
  }
  const words = raw.toLowerCase().split(/\s+/).filter(Boolean);
  const scored: Array<{ score: number; match: ToolMatch }> = [];
  for (const tool of tools) {
    const name = tool.name.toLowerCase();
    const hint = tool.searchHint.toLowerCase();
    let score = 0;
    for (const word of words) {
      if (name.includes(word)) score += 5;
      if (hint.includes(word)) score += 3;
      if (tool.aliases.some((a) => a.toLowerCase().includes(word))) score += 2;
    }
    if (score > 0) scored.push({ score, match: { name: tool.name, hint: tool.searchHint } });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((item) => item.match);
}

export function deferredToolNames(): string[] {
  return currentTools().filter((tool) => tool.shouldDefer).map((tool) => tool.name);
}