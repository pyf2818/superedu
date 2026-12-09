/**
 * 产物版本与差异：
 * - 同一「基名」的产物视为同一份东西的不同版本（内核写文件时会带 `-<短哈希>` 后缀）；
 * - 差异用行级 LCS；两文件都很大时退化为「公共前后缀 + 替换块」，并如实标记 degraded，
 *   而不是假装算出了精确差异。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

export interface ArtifactVersion { name: string; size: number; updatedAt: number; type: string; text: boolean }
export interface VersionGroup { base: string; versions: ArtifactVersion[]; textVersions: number; comparable: boolean }

const TEXT_TYPES = new Set(['.md', '.html', '.htm', '.txt', '.csv', '.json', '.css', '.ts', '.js', '.tsv']);

export function isTextArtifact(name: string): boolean {
  return TEXT_TYPES.has(extname(name).toLowerCase());
}

/** `为Python…-mxev3gz1.md` → `为Python…`；`courseware-mxev3h23.html` → `courseware` */
export function baseNameOf(name: string): string {
  const ext = extname(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  return stem.replace(/-[0-9a-z]{6,12}$/i, '') || stem;
}

export function listVersions(dir: string): ArtifactVersion[] {
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((n) => statSync(join(dir, n)).isFile());
  } catch {
    return [];
  }
  return names.map((name) => {
    const stat = statSync(join(dir, name));
    return {
      name,
      size: stat.size,
      updatedAt: stat.mtimeMs,
      type: extname(name).replace('.', '') || 'bin',
      text: isTextArtifact(name),
    };
  });
}

/**
 * 按「基名」分组；同一份教案的 Markdown 与它的导出件（docx/pdf/pptx/xlsx）会落在同一组里，
 * 因此组内显式标注哪些版本可做版本对比——只有文本类彼此可比，二进制版本不参与对比。
 */
export function groupVersions(dir: string): VersionGroup[] {
  const buckets = new Map<string, ArtifactVersion[]>();
  for (const item of listVersions(dir)) {
    const base = baseNameOf(item.name);
    const list = buckets.get(base) ?? [];
    list.push(item);
    buckets.set(base, list);
  }
  return [...buckets.entries()]
    .map(([base, versions]) => {
      const sorted = versions.sort((a, b) => a.updatedAt - b.updatedAt);
      const textVersions = sorted.filter((v) => v.text).length;
      return { base, versions: sorted, textVersions, comparable: textVersions >= 2 };
    })
    .sort((a, b) => (b.versions.at(-1)?.updatedAt ?? 0) - (a.versions.at(-1)?.updatedAt ?? 0));
}

export interface DiffRow { type: 'same' | 'add' | 'del'; a?: number; b?: number; text: string }

export interface DiffResult {
  rows: DiffRow[];
  added: number;
  removed: number;
  truncated: boolean;
  degraded: boolean;
  note: string;
}

const MAX_ROWS = 800;
const MAX_CELLS = 250000;

function splitLines(text: string): string[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines.length > 1 && lines.at(-1) === '') lines.pop();
  return lines;
}

export function lineDiff(aText: string, bText: string): DiffResult {
  const a = splitLines(aText);
  const b = splitLines(bText);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);

  const rows: DiffRow[] = [];
  for (let i = 0; i < start; i += 1) rows.push({ type: 'same', a: i + 1, b: i + 1, text: a[i] ?? '' });

  let degraded = false;
  let added = 0;
  let removed = 0;

  if (midA.length * midB.length <= MAX_CELLS) {
    // 标准 LCS：规模可控时给出精确的行级差异
    const dp: number[][] = Array.from({ length: midA.length + 1 }, () => new Array<number>(midB.length + 1).fill(0));
    for (let i = midA.length - 1; i >= 0; i -= 1) {
      for (let j = midB.length - 1; j >= 0; j -= 1) {
        const row = dp[i] as number[];
        const next = dp[i + 1] as number[];
        row[j] = midA[i] === midB[j] ? (next[j + 1] ?? 0) + 1 : Math.max(next[j] ?? 0, row[j + 1] ?? 0);
      }
    }
    let i = 0;
    let j = 0;
    while (i < midA.length && j < midB.length) {
      if (midA[i] === midB[j]) {
        rows.push({ type: 'same', a: start + i + 1, b: start + j + 1, text: midA[i] ?? '' });
        i += 1;
        j += 1;
      } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
        rows.push({ type: 'del', a: start + i + 1, text: midA[i] ?? '' });
        removed += 1;
        i += 1;
      } else {
        rows.push({ type: 'add', b: start + j + 1, text: midB[j] ?? '' });
        added += 1;
        j += 1;
      }
    }
    while (i < midA.length) { rows.push({ type: 'del', a: start + i + 1, text: midA[i] ?? '' }); removed += 1; i += 1; }
    while (j < midB.length) { rows.push({ type: 'add', b: start + j + 1, text: midB[j] ?? '' }); added += 1; j += 1; }
  } else {
    degraded = true;
    removed = midA.length;
    added = midB.length;
    for (let i = 0; i < midA.length; i += 1) rows.push({ type: 'del', a: start + i + 1, text: midA[i] ?? '' });
    for (let j = 0; j < midB.length; j += 1) rows.push({ type: 'add', b: start + j + 1, text: midB[j] ?? '' });
  }

  for (let k = 0; k < a.length - endA; k += 1) {
    rows.push({ type: 'same', a: endA + k + 1, b: endB + k + 1, text: a[endA + k] ?? '' });
  }

  const truncated = rows.length > MAX_ROWS;
  const note = degraded
    ? '两个版本差异过大，已退化为「公共前后缀 + 替换块」的粗略差异（未做逐行对齐）。'
    : truncated
      ? '差异行数过多，仅显示前 ' + MAX_ROWS + ' 行。'
      : '行级差异（基于最长公共子序列）。';
  return { rows: truncated ? rows.slice(0, MAX_ROWS) : rows, added, removed, truncated, degraded, note };
}

export function readArtifact(dir: string, name: string, maxBytes = 512 * 1024): { ok: true; text: string } | { ok: false; reason: string } {
  const abs = join(dir, name);
  try {
    const stat = statSync(abs);
    if (stat.size > maxBytes) return { ok: false, reason: '文件超过 512KB，暂不支持在线对比' };
    return { ok: true, text: readFileSync(abs, 'utf8') };
  } catch {
    return { ok: false, reason: '文件不存在' };
  }
}