/** 知识库检索工具：检索实现由服务层注入（本地词法检索 / 向量检索可互换） */
import type { Citation } from '../../../packages/sdk/src/index.ts';
import type { ToolSpec } from './types.ts';
import { num, str } from './types.ts';

export interface KnowledgeSource {
  search(query: string, opts: { baseIds: string[]; topK: number }): Promise<Citation[]>;
}

/** 服务层启动时注入，避免工具层反向依赖服务层（依赖方向始终由外向内） */
let source: KnowledgeSource = { search: async () => [] };

export function bindKnowledgeSource(next: KnowledgeSource): void {
  source = next;
}

export const kbTools: ToolSpec[] = [
  {
    name: 'kb.search',
    description: '在教师选定/学生可见的知识库中检索证据，返回带来源与片段的引用',
    parameters: {
      query: { type: 'string', description: '检索问题或关键词', required: true },
      topK: { type: 'number', description: '返回条数，默认 5' },
    },
    async handler(args, ctx) {
      const query = str(args, 'query');
      const topK = num(args, 'topK', 5);
      const citations = await source.search(query, { baseIds: ctx.kbBaseIds, topK });
      if (citations.length === 0) {
        return { ok: false, digest: '未检索到证据：' + query, error: 'no_evidence', citations: [] };
      }
      return { ok: true, digest: '命中 ' + citations.length + ' 条证据', citations, data: { query } };
    },
  },
];
