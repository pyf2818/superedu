/**
 * LLM 容错抽取：规则抽取（extract.ts）没命中、但原文确实有日期线索时的第二层补救。
 *
 * 三条硬口径，防止模型「一本正经地编」：
 *  1. 模型只负责从原文里找，输出必须引用原文出现过的日期片段；
 *  2. 任何不在原文里的日期字符串直接丢弃（不做模糊匹配、不补全年份）；
 *  3. 类目只能取枚举值，证据必须能在原文里找到；任一项不满足就整条不要。
 * 解析失败/模型不可用一律返回空数组并由调用方在源上记 lastError，不阻塞其他源。
 */
import { parseDate, type TimelineNode } from './extract.ts';
import type { Capability, ModelMessage, ModelProvider } from '../../models/provider.ts';

export type LlmExtract = (text: string) => Promise<string>;

interface Draft {
  dateText: string;
  category: string;
  title: string;
  evidence: string;
}

const CATEGORIES = ['规程', '报名', '材料', '比赛', '公示', '其他'];
const SYSTEM = [
  '你是赛事通知抽取器。只能从给定原文中摘出带日期的事项，禁止推测、补全或编造任何日期。',
  '输出严格 JSON 数组，每项含 dateText（原文中的日期原话）、category（规程/报名/材料/比赛/公示/其他）、title（不超过 60 字）、evidence（原文片段）。',
  '原文没有明确日期的事项不要输出。无法判断时输出 []。不要输出解释文字。',
].join('\n');

/** 从模型回复里取第一个 JSON 数组：容忍 ```json 包裹与前后说明文字 */
function parseDrafts(reply: string): Draft[] {
  const match = reply.match(/\[[\s\S]*\]/);
  if (!match) return [];
  try {
    const value = JSON.parse(match[0]) as unknown;
    if (!Array.isArray(value)) return [];
    return value.filter((row): row is Draft => {
      if (!row || typeof row !== 'object') return false;
      const r = row as Record<string, unknown>;
      return typeof r.dateText === 'string' && typeof r.title === 'string' && typeof r.evidence === 'string'
        && typeof r.category === 'string';
    }).slice(0, 20);
  } catch {
    return [];
  }
}

/** 用模型能力构造抽取回调；调用方注入 provider 与 capability，不把模型实现绑进采集层 */
export function llmExtractor(provider: ModelProvider, capability: Capability = 'fast.chat'): LlmExtract {
  return async (text) => {
    let reply = '';
    const messages: ModelMessage[] = [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: text.slice(0, 20000) },
    ];
    for await (const chunk of provider.stream({ capability, messages, tools: [] })) {
      if (chunk.type === 'delta') reply += chunk.text;
      if (chunk.type === 'done' && chunk.reason === 'error') throw new Error(chunk.message ?? '模型抽取失败');
    }
    return reply;
  };
}

/**
 * 规则零命中时的兜底抽取：把模型草稿逐条按原文校验，合法的转成 TimelineNode。
 * 只接受 dateText 确确实实出现在原文、且能被 parseDate 解析的条目。
 */
export async function extractNodesWithLlm(
  text: string,
  source: { id: string; name: string; url?: string },
  extract: LlmExtract,
  existing: TimelineNode[],
): Promise<{ nodes: TimelineNode[]; error?: string }> {
  const sample = text.slice(0, 20000);
  let drafts: Draft[];
  try {
    drafts = parseDrafts(await extract(sample));
  } catch (err) {
    return { nodes: [], error: err instanceof Error ? err.message : String(err) };
  }
  const nodes: TimelineNode[] = [];
  for (const draft of drafts) {
    const dateText = draft.dateText.trim();
    const evidence = draft.evidence.trim();
    // 防编造：日期与证据都必须在原文里逐字出现
    if (!dateText || !sample.includes(dateText) || !evidence || !sample.includes(evidence)) continue;
    const parsed = parseDate(dateText);
    if (!parsed) continue;
    if (!CATEGORIES.includes(draft.category)) continue;
    const key = draft.category + '|' + (parsed.iso ?? parsed.text) + '|' + source.id;
    if (existing.some((n) => n.category + '|' + (n.date ?? n.dateText) + '|' + n.sourceId === key)) continue;
    if (nodes.some((n) => n.category + '|' + (n.date ?? n.dateText) + '|' + n.sourceId === key)) continue;
    const title = draft.title.trim().slice(0, 60) || evidence.slice(0, 60);
    nodes.push({
      id: 'n-llm-' + source.id + '-' + nodes.length,
      category: draft.category as TimelineNode['category'],
      title,
      date: parsed.iso,
      dateText: parsed.text,
      sourceId: source.id,
      sourceName: source.name,
      ...(source.url ? { sourceUrl: source.url } : {}),
      evidence: evidence.slice(0, 160),
      confidence: 'low', // LLM 抽取一律低置信，界面提示人工校核
    });
  }
  return { nodes };
}
