/** 文件工具：只读/只写工作区，路径越界由沙箱拦截 */
import { readFileSync, writeFileSync } from 'node:fs';
import type { ToolSpec } from './types.ts';
import { str } from './types.ts';

export const fsTools: ToolSpec[] = [
  {
    name: 'fs.read',
    description: '读取工作区内文件的文本内容（表格、文稿、代码均可）',
    parameters: { path: { type: 'string', description: '相对工作区的路径', required: true } },
    async handler(args, ctx) {
      const rel = str(args, 'path', 'uploads/input.csv');
      try {
        const abs = ctx.sandbox.resolveRead(rel);
        const text = readFileSync(abs, 'utf8');
        const rows = text.split('\n').length;
        return { ok: true, digest: '读取成功 ' + rel + '（' + text.length + ' 字符 / ' + rows + ' 行）', data: { path: abs, rows, preview: text.slice(0, 1000) } };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { ok: false, digest: '读取失败：' + message, error: 'read_failed' };
      }
    },
  },
  {
    name: 'fs.write',
    description: '把文本写入工作区指定路径（非产物目录，属 L2 动作）',
    parameters: {
      path: { type: 'string', description: '相对工作区路径', required: true },
      content: { type: 'string', description: '写入内容', required: true },
    },
    async handler(args, ctx) {
      const rel = str(args, 'path');
      const content = str(args, 'content');
      const abs = ctx.sandbox.resolveWrite(rel);
      writeFileSync(abs, content, 'utf8');
      return { ok: true, digest: '已写入 ' + rel + '（' + content.length + ' 字符）', data: { path: abs } };
    },
  },
];
