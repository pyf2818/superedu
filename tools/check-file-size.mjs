/**
 * 巨型文件守卫：单文件行数与体积硬上限。
 * 目的：防止「一个文件写到 2000 行」这类后期无法维护的债务。
 * 超限时的正确做法是拆分，而不是加白名单（白名单仅用于确实不可拆的场景，且需注明原因）。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, extname, relative } from 'node:path';

const ROOT = process.cwd();
const SCAN_DIRS = ['apps', 'packages', 'agent-runtime', 'services', 'tools', 'skills'];
const IGNORE_DIRS = new Set(['node_modules', 'dist', '.vite', 'generated', 'coverage', 'scaffold']);
/* 说明：tools/scaffold 为一次性脚手架生成器，生成结构后即冻结，故豁免体积检查； */
const LIMITS = { '.vue': { lines: 300, bytes: 12288 }, '.ts': { lines: 300, bytes: 12288 },
  '.css': { lines: 300, bytes: 12288 }, '.mjs': { lines: 400, bytes: 20480 }, '.js': { lines: 300, bytes: 12288 } };
/** 允许超限的文件及原因（务必写明不可拆的理由） */
const ALLOW = {
  'packages/design-tokens/tokens.json': '设计令牌单一事实源，属数据文件，天然呈单表结构',
};

function walk(dir, out = []) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) { if (!IGNORE_DIRS.has(e.name)) walk(full, out); }
    else out.push(full);
  }
  return out;
}

const all = [];
for (const d of SCAN_DIRS) all.push(...walk(join(ROOT, d)));

const violations = [];
const sizes = [];
for (const f of all) {
  const ext = extname(f);
  const limit = LIMITS[ext];
  if (!limit) continue;
  const rel = relative(ROOT, f).replace(/\\/g, '/');
  const raw = readFileSync(f);
  const lineCount = raw.toString('utf8').split('\n').length;
  sizes.push({ rel, lineCount, bytes: raw.length });
  if (ALLOW[rel]) continue;
  if (lineCount > limit.lines || raw.length > limit.bytes) {
    violations.push(rel + '  →  ' + lineCount + ' 行 / ' + raw.length + ' 字节（上限 ' + limit.lines + ' 行 / ' + limit.bytes + ' 字节）');
  }
}

sizes.sort((a, b) => b.lineCount - a.lineCount);
console.log('— 最大的 10 个文件（用于持续观察是否正在膨胀）—');
for (const s of sizes.slice(0, 10)) console.log(String(s.lineCount).padStart(5), s.rel);
console.log('');
if (violations.length) {
  console.error('✗ 存在超限文件，请拆分而非加白名单：');
  for (const v of violations) console.error('  - ' + v);
  process.exit(1);
}
console.log('✓ 文件体积检查通过（共扫描 ' + sizes.length + ' 个源文件）');
