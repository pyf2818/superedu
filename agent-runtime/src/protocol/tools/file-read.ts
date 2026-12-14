/** Read / Glob：读文件与按模式找文件。两者都是只读、可并发，返回结构对齐原协议（numLines/startLine/totalLines、numFiles/truncated） */
import { readdirSync, readFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import type { JsonSchema, Tool } from '../types.ts';
import { buildTool } from '../types.ts';
import { relPath, resolveInside } from '../state.ts';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.vite', 'coverage', '.agent']);
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
const MAX_GLOB = 100;

export const ReadSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['file_path'],
  properties: {
    file_path: { type: 'string', description: '要读取的文件绝对路径（或工作区相对路径）' },
    offset: { type: 'integer', minimum: 0, description: '起始行号，仅在文件过大时使用' },
    limit: { type: 'integer', minimum: 1, description: '读取行数，仅在文件过大时使用' },
    pages: { type: 'string', description: 'PDF 页码范围（本运行时暂不支持 PDF 解析）' },
  },
};

export const readTool: Tool<JsonSchema> = buildTool({
  name: 'Read',
  searchHint: 'read files, images, notebooks',
  inputSchema: ReadSchema,
  maxResultSizeChars: Number.POSITIVE_INFINITY,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  description: () => '读取本地文件内容（文本 / 图片 / notebook）',
  async prompt() {
    return '默认一次读取整个文件；文件过大时再给 offset / limit。图片返回 base64，notebook 返回 cell 列表。';
  },
  async call(args, ctx) {
    const abs = resolveInside(ctx.workspaceRoot, String(args.file_path));
    const ext = extname(abs).toLowerCase();
    if (ext === '.pdf') throw new Error('PDF 文本解析未接线：请用 office.read 技能或先转文本');
    if (IMAGE_EXT.has(ext)) {
      const buf = readFileSync(abs);
      return {
        data: {
          type: 'image',
          file: {
            filePath: relPath(ctx.workspaceRoot, abs),
            base64: buf.toString('base64'),
            type: 'image/' + (ext === '.jpg' ? 'jpeg' : ext.slice(1)),
            originalSize: buf.length,
          },
        },
      };
    }
    const text = readFileSync(abs, 'utf8');
    if (ext === '.ipynb') {
      const parsed = JSON.parse(text) as { cells?: unknown[] };
      return { data: { type: 'notebook', file: { filePath: relPath(ctx.workspaceRoot, abs), cells: parsed.cells ?? [] } } };
    }
    const lines = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n');
    const offset = typeof args.offset === 'number' ? args.offset : 0;
    const limit = typeof args.limit === 'number' ? args.limit : lines.length;
    const slice = lines.slice(offset, offset + limit);
    return {
      data: {
        type: 'text',
        file: {
          filePath: relPath(ctx.workspaceRoot, abs),
          content: slice.join('\n'),
          numLines: slice.length,
          startLine: offset + 1,
          totalLines: lines.length,
        },
      },
    };
  },
  getToolUseSummary(input) {
    const file = typeof input.file_path === 'string' ? basename(input.file_path) : '';
    return file ? 'Reading ' + file : null;
  },
});

/** glob → 正则：支持 **、*、?，其余字符转义 */
export function globToRegExp(pattern: string): RegExp {
  let out = '^';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        out += '.*';
        i += 1;
        if (pattern[i + 1] === '/') i += 1;
      } else out += '[^/]*';
    } else if (ch === '?') out += '[^/]';
    else if ('\\^$+.()|{}[]'.includes(ch as string)) out += '\\' + ch;
    else out += ch === '/' ? '/' : ch;
  }
  return new RegExp(out + '$');
}

export function walkFiles(root: string, base: string, out: string[], limit: number): void {
  if (out.length >= limit) return;
  let entries;
  try {
    entries = readdirSync(base, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (out.length >= limit) return;
    if (entry.name.startsWith('.') && entry.name !== '.agent') continue;
    const full = join(base, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walkFiles(root, full, out, limit);
    } else out.push(relPath(root, full));
  }
}

export const GlobSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['pattern'],
  properties: {
    pattern: { type: 'string', description: 'glob 模式，如 **/*.ts' },
    path: { type: 'string', description: '搜索目录，默认工作区根' },
  },
};

export const globTool: Tool<JsonSchema> = buildTool({
  name: 'Glob',
  searchHint: 'find files by name pattern or wildcard',
  inputSchema: GlobSchema,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  description: () => '按文件名模式查找文件',
  async prompt() {
    return '用 ** 递归、* 单层、? 单字符。默认最多返回 100 个，超出时 truncated=true。';
  },
  async call(args, ctx) {
    const started = Date.now();
    const base = args.path ? resolveInside(ctx.workspaceRoot, String(args.path)) : ctx.workspaceRoot;
    const re = globToRegExp(String(args.pattern));
    const all: string[] = [];
    walkFiles(ctx.workspaceRoot, base, all, 5000);
    const hits = all.filter((p) => re.test(p) || re.test(basename(p)));
    const filenames = hits.slice(0, MAX_GLOB);
    return {
      data: {
        durationMs: Date.now() - started,
        numFiles: hits.length,
        filenames,
        truncated: hits.length > filenames.length,
      },
    };
  },
});