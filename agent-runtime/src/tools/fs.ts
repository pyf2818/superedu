/** 文件工具：只读/只写工作区，路径越界由沙箱拦截；list 用于先看清目录再决定读哪个 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ToolSpec } from './types.ts';
import { str } from './types.ts';

const MAX_LIST = 200;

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
      try {
        const abs = ctx.sandbox.resolveWrite(rel);
        // 允许写新子目录：模型给的路径常常是 docs/xxx.md 这种还不存在的位置
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, content, 'utf8');
        return { ok: true, digest: '已写入 ' + rel + '（' + content.length + ' 字符）', data: { path: abs } };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { ok: false, digest: '写入失败：' + message, error: 'write_failed' };
      }
    },
  },
  {
    name: 'fs.edit',
    description: '就地修改工作区里已有的文本文件：按原文片段替换，要求片段唯一命中，避免误改',
    parameters: {
      path: { type: 'string', description: '相对工作区路径', required: true },
      find: { type: 'string', description: '要替换的原文片段（必须唯一命中）', required: true },
      replace: { type: 'string', description: '替换后的内容', required: true },
    },
    async handler(args, ctx) {
      const rel = str(args, 'path');
      const find = str(args, 'find');
      const replace = str(args, 'replace');
      if (!find) return { ok: false, digest: '片段为空，拒绝修改：' + rel, error: 'empty_find' };
      try {
        const absRead = ctx.sandbox.resolveRead(rel);
        const text = readFileSync(absRead, 'utf8');
        const hits = text.split(find).length - 1;
        if (hits === 0) return { ok: false, digest: '没找到该片段，文件未改动：' + rel, error: 'not_found' };
        if (hits > 1) return { ok: false, digest: '该片段命中 ' + hits + ' 处，请给出更长的唯一片段：' + rel, error: 'ambiguous' };
        const abs = ctx.sandbox.resolveWrite(rel);
        const next = text.replace(find, replace);
        writeFileSync(abs, next, 'utf8');
        return { ok: true, digest: '已修改 ' + rel + '（替换 1 处，' + (next.length - text.length) + ' 字符差）', data: { path: abs, delta: next.length - text.length } };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { ok: false, digest: '修改失败：' + message, error: 'edit_failed' };
      }
    },
  },
  {
    name: 'fs.list',
    description: '列出工作区某个目录下的文件与子目录（默认两级），先看清有什么再决定读哪个',
    parameters: {
      path: { type: 'string', description: '相对工作区路径，根目录传 .', required: false },
      depth: { type: 'number', description: '递归层数，默认 2，最多 3', required: false },
    },
    async handler(args, ctx) {
      const rel = str(args, 'path', '.');
      const depthRaw = Number(args.depth ?? 2);
      const depth = Number.isFinite(depthRaw) ? Math.min(Math.max(Math.trunc(depthRaw), 1), 3) : 2;
      try {
        const base = ctx.sandbox.resolveRead(rel);
        const items: Array<{ path: string; type: 'file' | 'dir'; size?: number }> = [];
        const walk = (dirAbs: string, prefix: string, level: number): void => {
          if (items.length >= MAX_LIST) return;
          for (const entry of readdirSync(dirAbs, { withFileTypes: true })) {
            if (entry.name.startsWith('.')) continue;
            const childPrefix = prefix ? prefix + '/' + entry.name : entry.name;
            if (entry.isDirectory()) {
              items.push({ path: childPrefix + '/', type: 'dir' });
              if (level < depth) walk(join(dirAbs, entry.name), childPrefix, level + 1);
            } else {
              const size = statSync(join(dirAbs, entry.name)).size;
              items.push({ path: childPrefix, type: 'file', size });
            }
            if (items.length >= MAX_LIST) return;
          }
        };
        walk(base, '', 1);
        const files = items.filter((i) => i.type === 'file').length;
        return {
          ok: true,
          digest: '列出 ' + rel + '：' + files + ' 个文件 / ' + (items.length - files) + ' 个目录' + (items.length >= MAX_LIST ? '（已截断）' : ''),
          data: { path: base, items },
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { ok: false, digest: '列目录失败：' + message, error: 'list_failed' };
      }
    },
  },
];