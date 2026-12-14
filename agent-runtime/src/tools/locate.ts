/** 快速定位：按文件名 + 内容一次搜出「在哪」，返回行号与片段，避免 agent 反复 glob/grep 试探 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolSpec } from './types.ts';
import { num, str } from './types.ts';

const SKIP_DIRS = new Set(['.git', 'node_modules', '.data', '.tasks', 'dist', '__pycache__']);
const TEXT_EXT = /\.(md|txt|ts|tsx|js|mjs|cjs|json|vue|css|html|htm|csv|yml|yaml|sql|py|java)$/i;
const MAX_FILES = 2000;
const MAX_BYTES = 512 * 1024;

interface Hit {
  path: string;
  name: boolean;
  lines: Array<{ no: number; text: string }>;
  score: number;
}

function walk(root: string, base: string, out: string[]): void {
  if (out.length >= MAX_FILES) return;
  let entries: string[];
  try {
    entries = readdirSync(join(root, base));
  } catch {
    return;
  }
  for (const entry of entries) {
    if (out.length >= MAX_FILES) return;
    const rel = base ? join(base, entry) : entry;
    let info;
    try {
      info = statSync(join(root, rel));
    } catch {
      continue;
    }
    if (info.isDirectory()) {
      if (!SKIP_DIRS.has(entry)) walk(root, rel, out);
    } else if (info.size <= MAX_BYTES) out.push(rel);
  }
}

/**
 * 读文件并取前 3 行命中。
 * 单独成函数：把「读文件 → 拆行 → 逐行匹配」从主循环里抽出来，主循环嵌套回到 4 层以内（max-depth 红线），行为不变。
 */
function matchLines(root: string, rel: string, pattern: RegExp): Array<{ no: number; text: string }> {
  let text = '';
  try {
    text = readFileSync(join(root, rel), 'utf8');
  } catch {
    return [];
  }
  const out: Array<{ no: number; text: string }> = [];
  const rows = text.split('\n');
  for (let i = 0; i < rows.length && out.length < 3; i += 1) {
    const row = rows[i] as string;
    if (pattern.test(row)) out.push({ no: i + 1, text: row.trim().slice(0, 160) });
  }
  return out;
}

export const locateTools: ToolSpec[] = [
  {
    name: 'fs.locate',
    description: '快速定位：按文件名与内容（支持正则）在 workspace 内一次搜出命中位置（含行号片段）',
    parameters: {
      query: { type: 'string', description: '文件名关键词或内容正则', required: true },
      path: { type: 'string', description: '限定子目录，默认整个工作区' },
      nameOnly: { type: 'boolean', description: '只看文件名，默认 false' },
      limit: { type: 'number', description: '最多返回文件数，默认 8' },
    },
    async handler(args, ctx) {
      const query = str(args, 'query').trim();
      if (!query) return { ok: false, digest: '查询为空', error: 'empty_query' };
      const nameOnly = args.nameOnly === true;
      const limit = Math.max(1, Math.min(30, num(args, 'limit', 8)));
      const sub = str(args, 'path').replace(/^[/\\]+/, '');
      let pattern: RegExp | undefined;
      if (!nameOnly) {
        try {
          pattern = new RegExp(query, 'i');
        } catch {
          pattern = undefined;
        }
      }
      const root = ctx.workspace.root;
      const files: string[] = [];
      walk(root, sub, files);
      const hits: Hit[] = [];
      for (const rel of files) {
        const nameHit = rel.toLowerCase().includes(query.toLowerCase());
        const lines = pattern && TEXT_EXT.test(rel) ? matchLines(root, rel, pattern) : [];
        if (!nameHit && !lines.length) continue;
        hits.push({ path: rel, name: nameHit, lines, score: (nameHit ? 5 : 0) + lines.length });
      }
      hits.sort((a, b) => b.score - a.score);
      const top = hits.slice(0, limit);
      if (!top.length) return { ok: false, digest: '未定位到匹配内容：' + query, error: 'not_found', data: { scanned: files.length } };
      const brief = top.map((hit) => hit.path + (hit.lines.length ? ':' + hit.lines[0]!.no : '')).join('；');
      return {
        ok: true,
        digest: '定位到 ' + hits.length + ' 个文件（扫 ' + files.length + '）：' + brief.slice(0, 200),
        data: { hits: top, scanned: files.length },
      };
    },
  },
];