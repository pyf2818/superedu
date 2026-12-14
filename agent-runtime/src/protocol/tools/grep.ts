/** Grep：按正则搜索文件内容。三种输出模式对齐原协议，上下文参数 -A/-B/-C 一律生效 */
import { readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { JsonSchema, Tool } from '../types.ts';
import { buildTool } from '../types.ts';
import { relPath, resolveInside } from '../state.ts';
import { walkFiles } from './file-read.ts';

const BINARY_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.zip', '.gz', '.exe', '.dll', '.ico', '.woff', '.woff2']);
const TYPE_EXT: Record<string, string[]> = {
  js: ['.js', '.mjs', '.cjs'],
  ts: ['.ts', '.tsx'],
  py: ['.py'],
  rust: ['.rs'],
  go: ['.go'],
  java: ['.java'],
  json: ['.json'],
  md: ['.md', '.markdown'],
  css: ['.css'],
  vue: ['.vue'],
};
const DEFAULT_HEAD_LIMIT = 200;

function matchFiles(root: string, base: string, glob: string, type: string): string[] {
  const all: string[] = [];
  walkFiles(root, base, all, 20000);
  const extFilter = type && TYPE_EXT[type] ? new Set(TYPE_EXT[type]) : null;
  const globRe = glob ? new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*?/g, '.*').replace(/\?/g, '.') + '$') : null;
  return all.filter((p) => {
    if (extFilter && !extFilter.has(extname(p).toLowerCase())) return false;
    if (globRe && !globRe.test(p) && !globRe.test(p.split('/').pop() ?? '')) return false;
    return true;
  });
}

export const GrepSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['pattern'],
  properties: {
    pattern: { type: 'string', description: '正则表达式' },
    path: { type: 'string', description: '搜索的文件或目录，默认工作区根' },
    glob: { type: 'string', description: '文件名过滤，如 *.ts' },
    output_mode: { type: 'string', enum: ['content', 'files_with_matches', 'count'], description: '输出模式，默认 files_with_matches' },
    '-B': { type: 'number', description: '匹配前上下文行数' },
    '-A': { type: 'number', description: '匹配后上下文行数' },
    '-C': { type: 'number', description: '前后上下文行数（同 context）' },
    context: { type: 'number', description: '前后上下文行数' },
    '-n': { type: 'boolean', default: true, description: '显示行号' },
    '-i': { type: 'boolean', description: '忽略大小写' },
    type: { type: 'string', description: '按文件类型过滤（js/ts/py/rust/go/java/json/md/css/vue）' },
    head_limit: { type: 'number', description: '结果条数上限，默认 200' },
  },
};

export const grepTool: Tool<JsonSchema> = buildTool({
  name: 'Grep',
  searchHint: 'search file contents with regex',
  inputSchema: GrepSchema,
  maxResultSizeChars: 20_000,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  description: () => '用正则搜索文件内容',
  async prompt() {
    return 'output_mode=content 时按 -A/-B/-C 带上下文；files_with_matches 只给文件名；count 给每文件命中数。';
  },
  async call(args, ctx) {
    const mode = String(args.output_mode ?? 'files_with_matches');
    const re = new RegExp(String(args.pattern), args['-i'] === true ? 'i' : '');
    const base = args.path ? resolveInside(ctx.workspaceRoot, String(args.path)) : ctx.workspaceRoot;
    const headLimit = typeof args.head_limit === 'number' ? args.head_limit : DEFAULT_HEAD_LIMIT;
    const before = Number(args['-B'] ?? args['-C'] ?? args.context ?? 0);
    const after = Number(args['-A'] ?? args['-C'] ?? args.context ?? 0);
    const withLineNo = args['-n'] !== false;
    const targets = statSync(base).isFile() ? [relPath(ctx.workspaceRoot, base)] : matchFiles(ctx.workspaceRoot, base, String(args.glob ?? ''), String(args.type ?? ''));
    const filenames: string[] = [];
    const chunks: string[] = [];
    let numLines = 0;
    for (const rel of targets) {
      if (BINARY_EXT.has(extname(rel).toLowerCase())) continue;
      let text = '';
      try {
        text = readFileSync(join(ctx.workspaceRoot, rel), 'utf8');
      } catch {
        continue;
      }
      const lines = text.split('\n');
      const hits: number[] = [];
      lines.forEach((line, i) => {
        if (re.test(line)) hits.push(i);
      });
      if (!hits.length) continue;
      filenames.push(rel);
      if (mode === 'count') {
        chunks.push(rel + ':' + hits.length);
        numLines += 1;
        continue;
      }
      if (mode === 'content') {
        const shown = new Set<number>();
        for (const hit of hits) {
          for (let i = Math.max(0, hit - before); i <= Math.min(lines.length - 1, hit + after); i += 1) shown.add(i);
        }
        for (const i of [...shown].sort((a, b) => a - b)) {
          chunks.push((withLineNo ? rel + ':' + (i + 1) + ':' : rel + ':') + (lines[i] ?? ''));
          numLines += 1;
        }
      }
      if (chunks.length >= headLimit) break;
    }
    return {
      data: {
        mode,
        numFiles: filenames.length,
        filenames,
        content: chunks.slice(0, headLimit).join('\n'),
        numLines,
      },
    };
  },
  getToolUseSummary(input) {
    return typeof input.pattern === 'string' ? 'Searching ' + input.pattern : null;
  },
});