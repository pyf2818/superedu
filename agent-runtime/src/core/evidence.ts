/**
 * 证据装配：开局自动取证 + 本轮可用证据合并。
 * 目的只有一个——用户选了知识库，回答就得带依据，而不是等模型「想起来」去调 kb.search。
 */
import type { AgentEvent, Citation } from '../../../packages/sdk/src/index.ts';
import { searchKnowledge } from '../tools/kb.ts';
import type { TaskInput, ToolContext } from './types.ts';

/** 开局自动检索：拿任务原话（或追问原话）在已选知识库里取证，检索不到就返回空，不打断任务 */
export async function seedEvidence(input: TaskInput, question?: string): Promise<Citation[]> {
  return dedupeCitations(await searchKnowledge(question ?? input.prompt, input.kbBaseIds, 5));
}

/** 执行前取证：写入上下文、广播 citation 事件，返回证据段落（直答路径直接拼进提示词） */
export async function collectEvidence(
  input: TaskInput, ctx: ToolContext, emit: (e: AgentEvent) => void, question?: string,
): Promise<string> {
  const cites = await seedEvidence(input, question);
  if (!cites.length) return '';
  ctx.seedCitations = cites;
  emit({ type: 'citation', taskId: ctx.taskId, sources: cites });
  return evidenceBlock(cites);
}

/** 本轮可用证据：开局取证的 + 本步新检索的，按（来源, 片段）去重，编号才对得上 */
export function evidenceOf(ctx: ToolContext): Citation[] {
  return dedupeCitations([...(ctx.seedCitations ?? []), ...(ctx.lastCitations ?? [])]);
}

export function dedupeCitations(list: Citation[]): Citation[] {
  const seen = new Set<string>();
  const out: Citation[] = [];
  for (const item of list) {
    const key = item.docId + '|' + item.snippet.slice(0, 40);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/** 证据段落：模型看到的引用口径与界面「依据」用的是同一份编号 */
export function evidenceBlock(list: Citation[]): string {
  if (!list.length) return '';
  return ['## 检索证据（引用时使用 [n] 标注）',
    ...list.map((c, i) => '[' + (i + 1) + '] 《' + c.docTitle + '》' + (c.page ? ' 第' + c.page + '页' : '') + ': ' + c.snippet)].join('\n');
}
