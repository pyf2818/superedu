/** 工作经验的沉淀：一轮对话跑完，把「问了什么 / 得出了什么」写进对应 Agent 的记忆 */
import { addMemory, type MindAgentId } from '@superedu/ui';

/** 这个存储位对应哪个 Agent 的大脑 */
export function mindIdOf(key: string): MindAgentId | null {
  const s = key.toLowerCase();
  if (s.includes('teach')) return 'teaching';
  if (s.includes('office')) return 'office';
  if (s.includes('competition')) return 'competition';
  if (s.includes('study') || s === '/' || s === 'default') return 'student';
  return null;
}

export function rememberTurn(storageKey: string, turns: Array<{ prompt?: string }>, summary: string, output: string): void {
  const id = mindIdOf(storageKey);
  if (!id) return;
  const prompt = (turns.at(-1)?.prompt ?? '').trim();
  if (!prompt) return;
  const text = (summary || output || '').replace(/\s+/g, ' ').trim();
  void addMemory(id, { title: prompt.slice(0, 40), summary: text.slice(0, 180) }).catch(() => { /* 记忆失败不打断已完成的对话 */ });
}
