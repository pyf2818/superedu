/**
 * 知识图谱的数据装配：资料 → 知识点节点 + 关键词节点 + 连线。
 * 只做「抽取与连线」，画图交给 KnowledgeGraph.vue，父页面不用关心这些细节。
 */
import { fetchLibraryText, type LibraryItem } from '../../../app/api-library.ts';

/** 节点类型：素材（课件/表格）/ 文章（教案文档）/ 资讯 / 本地文件（上传件）/ 标签（关键词） */
export type GraphGroup = 'material' | 'article' | 'news' | 'file' | 'tag';

export interface GraphNode {
  id: string;
  label: string;
  kind: 'doc' | 'tag';
  group: GraphGroup;
  /** 文档节点：资料库里的条目 id；关键词节点：所属文档 id */
  refId: string;
  weight: number;
}

export interface GraphLink { a: string; b: string }

const STOP = new Set([
  '我们', '这个', '可以', '以及', '进行', '通过', '使用', '一个', '没有', '就是', '如果', '因为',
  '所以', '这些', '什么', '怎么', '需要', '已经', '然后', '但是', '或者', '他们', '你们', '自己',
  '这样', '时候', '问题', '方法', '内容', '数据', '系统', '相关', '以下', '以上',
  'the', 'and', 'for', 'with', 'that', 'this',
]);

/** 中文取 2~3 字片段、英文取单词，按出现次数排前几；出现不到 2 次的不算关键词 */
function keywordsOf(text: string, limit = 5): Array<{ word: string; count: number }> {
  const counter = new Map<string, number>();
  for (const chunk of text.match(/[\u4e00-\u9fa5]{2,3}|[A-Za-z][A-Za-z0-9_+#.-]{2,20}/g) ?? []) {
    const word = /^[A-Za-z]/.test(chunk) ? chunk.toLowerCase() : chunk;
    if (STOP.has(word)) continue;
    counter.set(word, (counter.get(word) ?? 0) + 1);
  }
  return [...counter.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([word, count]) => ({ word, count }));
}

/** 资料条目的 kind/dir → 图谱节点类型：课件表格归素材，上传件归本地文件，其余文档归文章 */
function groupOf(doc: LibraryItem): GraphGroup {
  if (doc.kind === 'html' || doc.kind === 'sheet') return 'material';
  if (doc.dir === 'uploads') return 'file';
  return 'article';
}

/** 优先用「已入检索」的资料；一份都没有时退回全部资料，图谱不至于空着 */
export async function buildKnowledgeGraph(
  items: LibraryItem[],
  indexed: Set<string>,
  max = 12,
): Promise<{ nodes: GraphNode[]; links: GraphLink[] }> {
  const marked = items.filter((item) => indexed.has(item.name));
  const docs = (marked.length ? marked : items).slice(0, max);
  const nodes: GraphNode[] = [];
  const links: GraphLink[] = [];
  for (const doc of docs) {
    const docId = 'doc:' + doc.id;
    nodes.push({ id: docId, label: doc.name.replace(/\.[^.]+$/, ''), kind: 'doc', group: groupOf(doc), refId: doc.id, weight: 1 });
    let text = '';
    try {
      text = (await fetchLibraryText(doc.id)).text ?? '';
    } catch {
      text = doc.excerpt ?? '';
    }
    for (const kw of keywordsOf(text, 5)) {
      const tagId = 'tag:' + doc.id + ':' + kw.word;
      nodes.push({ id: tagId, label: kw.word, kind: 'tag', group: 'tag', refId: doc.id, weight: Math.min(3, kw.count) });
      links.push({ a: docId, b: tagId });
    }
  }
  return { nodes, links };
}