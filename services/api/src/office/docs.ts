/**
 * 工作区文档读写的服务层：把「产物/上传文件」翻译成编辑器能吃的结构，再按同一结构写回。
 * 读写都限定在 workspace/artifacts 与 workspace/uploads 两个目录内，文件名只允许 basename。
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { buildDocx, buildXlsx, readDocx, readXlsx } from '../../../../agent-runtime/src/index.ts';

/** 可以直接在浏览器里当文本改的格式 */
const TEXT_EXT = new Set(['.md', '.markdown', '.txt', '.csv', '.tsv', '.json', '.html', '.htm']);
/** 表格：CSV 当文本改，XLSX 解析成二维表 */
const SHEET_EXT = new Set(['.csv', '.tsv', '.xlsx']);
const NAME_RE = /^[\w\u4e00-\u9fa5.\-（）() ]+\.(md|markdown|txt|csv|tsv|json|html|htm|xlsx|docx)$/i;

export type DocKind = 'text' | 'sheet' | 'doc' | 'html';

export interface DocCell { value: string }
export interface DocView {
  name: string;
  kind: DocKind;
  ext: string;
  size: number;
  updatedAt: number;
  editable: true;
  /** text/doc：Markdown 或纯文本原文 */
  text?: string;
  /** sheet：二维表（首行为表头） */
  grid?: string[][];
  sheetName?: string;
  note: string;
}

export interface DocSaveInput {
  name: string;
  text?: string;
  grid?: string[][];
  sheetName?: string;
}

export interface DocSaveResult {
  name: string;
  size: number;
  updatedAt: number;
  kind: DocKind;
  note: string;
}

export function isEditableName(name: string): boolean {
  return NAME_RE.test(name) && !/[\\/:]/.test(name);
}

function dirsOf(root: string): string[] {
  return [join(root, 'artifacts'), join(root, 'uploads')];
}

/** 在两个受管目录里找文件；找不到就明确说不存在，不猜别的路径 */
function locate(root: string, name: string): string | null {
  if (!isEditableName(name)) return null;
  for (const dir of dirsOf(root)) {
    const abs = join(dir, name);
    if (existsSync(abs) && statSync(abs).isFile()) return abs;
  }
  return null;
}

function kindOf(name: string): DocKind {
  const ext = extname(name).toLowerCase();
  if (ext === '.xlsx') return 'sheet';
  if (ext === '.docx') return 'doc';
  // 网页单独一类：前端据此给「代码 + 真渲染」的左右对照
  if (ext === '.html' || ext === '.htm') return 'html';
  if (SHEET_EXT.has(ext)) return 'sheet';
  if (TEXT_EXT.has(ext)) return 'text';
  return 'text';
}

/** CSV/TSV → 二维表：按引号切分，避免表格里的逗号把单元格拆开 */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
      continue;
    }
    if (ch === '"') { quoted = true; continue; }
    if (ch === delimiter) { row.push(cell); cell = ''; continue; }
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
    cell += ch;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

export function toDelimited(grid: string[][], delimiter: string): string {
  const esc = (value: string): string => {
    const v = String(value ?? '');
    return /["\n\r]|,|\t/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  };
  return grid.map((row) => row.map(esc).join(delimiter)).join('\n') + '\n';
}

export function describeDoc(root: string, rawName: string): DocView | null {
  const name = basename(rawName);
  const abs = locate(root, name);
  if (!abs) return null;
  const stat = statSync(abs);
  const ext = extname(name).toLowerCase();
  const base: DocView = {
    name, ext, size: stat.size, updatedAt: stat.mtimeMs, editable: true,
    kind: kindOf(name), note: '',
  };
  if (ext === '.xlsx') {
    const read = readXlsx(new Uint8Array(readFileSync(abs)));
    return { ...base, kind: 'sheet', sheetName: read.sheet, grid: [read.header, ...read.rows], note: '按单元格编辑；保存会重写成 xlsx（保留值，不保留公式与样式）。' };
  }
  if (ext === '.docx') {
    const read = readDocx(new Uint8Array(readFileSync(abs)));
    return { ...base, kind: 'doc', text: read.markdown, note: '段落与标题按 Markdown 呈现；保存会重建成 docx（保留文字层级，不保留批注与复杂样式）。' };
  }
  if (ext === '.csv' || ext === '.tsv') {
    const text = readFileSync(abs, 'utf8');
    const delimiter = ext === '.tsv' ? '\t' : ',';
    return { ...base, kind: 'sheet', grid: parseDelimited(text, delimiter), note: '按单元格编辑；保存会写回原格式文本。' };
  }
  const text = readFileSync(abs, 'utf8');
  if (ext === '.html' || ext === '.htm') {
    return { ...base, kind: 'html', text, note: '直接改 HTML 源码，右侧即时预览真实渲染。' };
  }
  return { ...base, kind: 'text', text, note: '纯文本编辑，保存即写回工作区。' };
}

export function saveDoc(root: string, input: DocSaveInput): DocSaveResult | { error: string } {
  const name = basename(input.name ?? '');
  const abs = locate(root, name)
    // 对话「送进创作台」会把正文存成新 Markdown：文本类允许新建（名字过 NAME_RE、只落受管目录）
    ?? (isEditableName(name) && /^\.md$|^\.markdown$|^\.txt$|^\.html?$/i.test(extname(name))
      ? join(root, 'artifacts', name)
      : null);
  if (!abs) return { error: '找不到这个文件（只允许改 artifacts/ 与 uploads/ 下已有的文件）：' + name };
  const ext = extname(name).toLowerCase();
  const kind = kindOf(name);
  try {
    if (kind === 'sheet' && Array.isArray(input.grid)) {
      const grid = input.grid.map((row) => row.map((cell) => String(cell ?? '')));
      if (ext === '.xlsx') writeFileSync(abs, buildXlsx(grid, { sheet: input.sheetName }).bytes);
      else writeFileSync(abs, toDelimited(grid, ext === '.tsv' ? '\t' : ','), 'utf8');
    } else {
      const text = String(input.text ?? '');
      if (ext === '.docx') writeFileSync(abs, buildDocx(text).bytes);
      else writeFileSync(abs, text, 'utf8');
    }
  } catch (err) {
    return { error: '写回失败：' + (err instanceof Error ? err.message : String(err)) };
  }
  const stat = statSync(abs);
  return { name, size: stat.size, updatedAt: stat.mtimeMs, kind, note: '已写回工作区，Agent 下次读到的是这份新内容。' };
}

/** 编辑器左栏的文件清单：只列可编辑格式，按最近修改排序 */
export function listDocs(root: string): Array<{ name: string; ext: string; kind: DocKind; size: number; updatedAt: number; dir: string }> {
  const out: Array<{ name: string; ext: string; kind: DocKind; size: number; updatedAt: number; dir: string }> = [];
  for (const dir of dirsOf(root)) {
    let names: string[] = [];
    try { names = readdirSync(dir); } catch { continue; }
    for (const name of names) {
      if (!isEditableName(name)) continue;
      const abs = join(dir, name);
      try {
        const stat = statSync(abs);
        if (!stat.isFile()) continue;
        out.push({ name, ext: extname(name).toLowerCase(), kind: kindOf(name), size: stat.size, updatedAt: stat.mtimeMs, dir: basename(dir) });
      } catch { /* 单个文件读不到不影响列表 */ }
    }
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}