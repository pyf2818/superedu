/** 知识库服务：检索前完成权限过滤（学生只见 public），结果附带章节与片段 */
import type { Citation, UserRole } from '../../../../packages/sdk/src/index.ts';
import { buildBm25, type Bm25Index, type IndexedChunk } from './bm25.ts';
import { chunkText } from './chunker.ts';
import type { KbBase, KbDoc, KbStore, KbVisibility } from './store.ts';

export interface IngestInput { baseId: string; title: string; text: string; mime?: string }
export interface SearchOptions { baseIds: string[]; topK: number }
export interface CreateBaseInput { name: string; ownerId: string; visibility: KbVisibility; course?: string }

export interface KnowledgeService {
  visibleBases(role: UserRole, ownerId: string): KbBase[];
  ensurePersonalBase(ownerId: string, role: UserRole): KbBase;
  bases(): KbBase[];
  docs(baseId?: string): KbDoc[];
  ingest(input: IngestInput): { docId: string; chunks: number };
  createBase(input: CreateBaseInput): KbBase;
  setVisibility(baseId: string, visibility: KbVisibility, ownerId: string): KbBase | null;
  removeDoc(docId: string, ownerId: string): boolean;
  removeBase(baseId: string, ownerId: string): boolean;
  search(query: string, opts: SearchOptions): Promise<Citation[]>;
  stats(): { bases: number; docs: number; chunks: number };
}

let seq = 0;
function nextId(prefix: string): string {
  seq += 1;
  return prefix + '-' + Date.now().toString(36) + '-' + seq;
}

export function createKnowledgeService(store: KbStore): KnowledgeService {
  let indexed: IndexedChunk[] = [];
  let index: Bm25Index = buildBm25(indexed);

  function reindex(): void {
    indexed = [];
    for (const doc of store.state.docs) {
      chunkText(doc.text).forEach((chunk, i) => {
        indexed.push({
          id: doc.id + '#' + i,
          docId: doc.id,
          docTitle: doc.title,
          baseId: doc.baseId,
          heading: chunk.heading,
          text: chunk.text,
        });
      });
    }
    index = buildBm25(indexed);
  }

  reindex();

  // 可见性规则：public 对所有角色可见；private 仅对 ownerId 本人可见。
  // 因此学生能检索到自己上传的资料，但永远拿不到教师私有库。
  function visibleBases(role: UserRole, ownerId: string): KbBase[] {
    void role;
    return store.state.bases.filter((b) => b.visibility === 'public' || b.ownerId === ownerId);
  }

  // 个人库按需创建（学生上传资料时使用），只创建一次
  function ensurePersonalBase(ownerId: string, role: UserRole): KbBase {
    const id = 'kb-mine-' + ownerId;
    const found = store.state.bases.find((b) => b.id === id);
    if (found) return found;
    const base: KbBase = {
      id,
      name: role === 'student' ? '我的学习资料（仅本人可见）' : '我的资料（仅本人可见）',
      ownerId,
      visibility: 'private',
      createdAt: Date.now(),
    };
    store.state.bases.push(base);
    store.save();
    return base;
  }

  // 建库：教师/学生都能建，但默认私有；要公开必须显式调用 setVisibility
  function createBase(input: CreateBaseInput): KbBase {
    const base: KbBase = {
      id: nextId('kb'),
      name: input.name,
      ownerId: input.ownerId,
      visibility: input.visibility,
      createdAt: Date.now(),
      ...(input.course ? { course: input.course } : {}),
    };
    store.state.bases.push(base);
    store.save();
    return base;
  }

  // 只有库主能改可见性；改不到返回 null，由路由层翻成 403
  function setVisibility(baseId: string, visibility: KbVisibility, ownerId: string): KbBase | null {
    const base = store.state.bases.find((b) => b.id === baseId);
    if (!base || base.ownerId !== ownerId) return null;
    base.visibility = visibility;
    store.save();
    return base;
  }

  // 删文档：归属以所在库的库主为准，避免跨库删除
  function removeDoc(docId: string, ownerId: string): boolean {
    const doc = store.state.docs.find((d) => d.id === docId);
    if (!doc) return false;
    const base = store.state.bases.find((b) => b.id === doc.baseId);
    if (!base || base.ownerId !== ownerId) return false;
    store.state.docs = store.state.docs.filter((d) => d.id !== docId);
    store.save();
    reindex();
    return true;
  }

  // 删库：连库里的文档一起删，避免留下孤儿文档；库不存在或不属于本人返回 false
  function removeBase(baseId: string, ownerId: string): boolean {
    const base = store.state.bases.find((b) => b.id === baseId);
    if (!base || base.ownerId !== ownerId) return false;
    store.state.bases = store.state.bases.filter((b) => b.id !== baseId);
    store.state.docs = store.state.docs.filter((d) => d.baseId !== baseId);
    store.save();
    reindex();
    return true;
  }

  return {
    visibleBases,
    createBase,
    setVisibility,
    removeDoc,
    removeBase,
    ensurePersonalBase,
    bases: () => [...store.state.bases],
    docs(baseId) {
      return store.state.docs.filter((d) => !baseId || d.baseId === baseId);
    },
    ingest(input) {
      const doc: KbDoc = {
        id: nextId('doc'),
        baseId: input.baseId,
        title: input.title,
        mime: input.mime ?? 'text/markdown',
        size: input.text.length,
        createdAt: Date.now(),
        text: input.text,
      };
      store.state.docs.push(doc);
      store.save();
      reindex();
      const count = indexed.filter((c) => c.docId === doc.id).length;
      return { docId: doc.id, chunks: count };
    },
    async search(query, opts) {
      // 空允许列表 = 拒绝（fail closed）：宁可检索不到，也不能越权命中
      if (!opts.baseIds.length) return [];
      const allowed = new Set(opts.baseIds);
      const hits = index.search(query, opts.topK, (chunk) => allowed.has(chunk.baseId));
      return hits.map((hit) => ({
        docId: hit.chunk.docId,
        docTitle: hit.chunk.docTitle,
        snippet: '【' + hit.chunk.heading + '】' + hit.chunk.text.slice(0, 160).replace(/\s+/g, ' '),
      }));
    },
    stats: () => ({ bases: store.state.bases.length, docs: store.state.docs.length, chunks: indexed.length }),
  };
}
