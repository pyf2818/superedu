/** 记忆工具：让 agent 自己「记住 / 回忆 / 忘掉」，与内核注入的记忆是同一份数据 */
import type { ToolContext } from '../core/types.ts';
import type { ToolSpec } from './types.ts';
import { num, str } from './types.ts';
import { createMemorySystem, memoryDir } from '../memory/index.ts';
import type { MemoryKind } from '../memory/types.ts';

const KINDS: MemoryKind[] = ['fact', 'preference', 'lesson', 'advice'];

function systemFor(ctx: ToolContext) {
  return createMemorySystem({ dir: memoryDir(ctx.workspace.data, ctx.user.id) });
}

export const memoryTools: ToolSpec[] = [
  {
    name: 'memory.save',
    description: '把值得长期记住的事实/偏好写进记忆（按 key 覆盖，自动脱敏密钥）',
    parameters: {
      text: { type: 'string', description: '要记住的内容', required: true },
      kind: { type: 'string', description: 'fact | preference | lesson | advice' },
      key: { type: 'string', description: '去重键，同名覆盖' },
      tags: { type: 'string', description: '逗号分隔标签' },
    },
    async handler(args, ctx) {
      const text = str(args, 'text').trim();
      if (!text) return { ok: false, digest: '记忆内容为空，未保存', error: 'empty_text' };
      const kindArg = str(args, 'kind', 'fact');
      const kind = (KINDS as string[]).includes(kindArg) ? (kindArg as MemoryKind) : 'fact';
      const tags = str(args, 'tags').split(',').map((tag) => tag.trim()).filter(Boolean);
      const record = systemFor(ctx).remember({ text, kind, key: str(args, 'key') || undefined, tags, source: ctx.taskId });
      return { ok: true, digest: '已记住（' + record.kind + '）：' + record.text.slice(0, 60), data: { id: record.id, key: record.key } };
    },
  },
  {
    name: 'memory.search',
    description: '按关键词检索长期记忆与同类任务经验',
    parameters: {
      query: { type: 'string', description: '检索词', required: true },
      limit: { type: 'number', description: '返回条数，默认 5' },
    },
    async handler(args, ctx) {
      const query = str(args, 'query').trim();
      if (!query) return { ok: false, digest: '检索词为空', error: 'empty_query' };
      const system = systemFor(ctx);
      const hits = system.search(query, num(args, 'limit', 5));
      const advice = system.adviceFor(query);
      const lines = hits.map((hit) => '- [' + hit.kind + '] ' + hit.text.slice(0, 120));
      for (const item of advice) lines.push('- [经验] ' + item.text);
      return {
        ok: true,
        digest: hits.length || advice.length ? '记忆命中 ' + hits.length + ' 条 / 经验 ' + advice.length + ' 条' : '没有命中记忆',
        data: { hits: hits.map((hit) => ({ id: hit.id, kind: hit.kind, text: hit.text })), advice: advice.map((item) => item.text) },
      };
    },
  },
  {
    name: 'memory.forget',
    description: '按 id 或 key 删除一条记忆（用户要求「忘掉」时用）',
    parameters: { id: { type: 'string', description: '记忆 id 或 key', required: true } },
    async handler(args, ctx) {
      const id = str(args, 'id').trim();
      if (!id) return { ok: false, digest: '缺少 id', error: 'missing_id' };
      const removed = systemFor(ctx).forget(id);
      return { ok: removed, digest: removed ? '已删除记忆：' + id : '未找到该记忆：' + id, error: removed ? undefined : 'not_found' };
    },
  },
];