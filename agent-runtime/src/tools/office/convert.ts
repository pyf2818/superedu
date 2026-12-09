/**
 * 格式转换服务：Agent 工具与 API 路由共用同一份实现，
 * 避免「Agent 能导出、按钮导出另一套行为」这种两套逻辑不一致的老问题。
 */
import { parseMarkdown } from './markdown.ts';
import { buildDocx, readDocx } from './docx.ts';
import { buildXlsx, readXlsx } from './xlsx.ts';
import { buildPptx, outlineToSlides, readPptx } from './pptx.ts';
import { htmlToPdf } from './pdf.ts';
import { readPdfText } from './pdf-text.ts';
import { markdownToHtml } from './html.ts';
import type { BrowserBinary } from '../browser/cdp.ts';

export type OfficeFormat = 'docx' | 'pdf' | 'pptx' | 'xlsx';
export const OFFICE_FORMATS: OfficeFormat[] = ['docx', 'pdf', 'pptx', 'xlsx'];

/** 源文件类型：决定能导出成什么（md→全部；html→pdf；csv/tsv→xlsx；md 表格→xlsx） */
export type SourceKind = 'markdown' | 'html' | 'table' | 'docx' | 'xlsx' | 'pptx' | 'pdf' | 'unknown';

export function detectKind(name: string): SourceKind {
  const lower = name.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'markdown';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.csv') || lower.endsWith('.tsv')) return 'table';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.xlsx')) return 'xlsx';
  if (lower.endsWith('.pptx')) return 'pptx';
  if (lower.endsWith('.pdf')) return 'pdf';
  return 'unknown';
}

export function exportableFormats(kind: SourceKind): OfficeFormat[] {
  if (kind === 'markdown') return ['pdf', 'docx', 'pptx', 'xlsx'];
  if (kind === 'html') return ['pdf'];
  if (kind === 'table') return ['xlsx'];
  return [];
}

/** 逗号/制表符分隔或 Markdown 表格 → 二维表（导出 Excel 用） */
export function parseTableText(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((line) => line.trim() !== '');
  if (lines.length === 0) return [];
  if (lines.every((line) => line.trim().startsWith('|'))) {
    const table = parseMarkdown(lines.join('\n')).find((block) => block.kind === 'table');
    return table?.rows ?? [];
  }
  const delimiter = lines.some((line) => line.includes('\t')) ? '\t' : ',';
  return lines.map((line) => line.split(delimiter).map((cell) => cell.trim().replace(/^"|"$/g, '')));
}

export interface ConvertOptions {
  text: string;
  /** 源文件名，用于标题兜底与类型判断 */
  name: string;
  format: OfficeFormat;
  title: string;
  workDir: string;
  binary?: BrowserBinary | null;
}

export interface ConvertOutcome {
  ok: boolean;
  bytes: Uint8Array;
  note: string;
  /** 表头信息：Excel 导出时回带行列数 */
  rows?: number;
  cols?: number;
}

/** 把文本/表格内容转成目标格式；浏览器不可用时 PDF 会如实失败 */
export async function convertText(opts: ConvertOptions): Promise<ConvertOutcome> {
  const title = opts.title || opts.name;
  const kind = detectKind(opts.name);
  if (!exportableFormats(kind).includes(opts.format)) {
    return { ok: false, bytes: new Uint8Array(), note: '「' + kind + '」类型的源文件不支持导出为 .' + opts.format };
  }
  if (opts.format === 'docx') {
    const built = buildDocx(opts.text, { title });
    return { ok: true, bytes: built.bytes, note: 'Word 文稿，' + built.blocks + ' 个段落/表格块' };
  }
  if (opts.format === 'pptx') {
    const outline = outlineToSlides(opts.text, title);
    const built = buildPptx(outline.slides, { title: outline.title });
    return { ok: true, bytes: built.bytes, note: '演示文稿，' + built.slides + ' 页' };
  }
  if (opts.format === 'xlsx') {
    const rows = parseTableText(opts.text);
    if (rows.length === 0) return { ok: false, bytes: new Uint8Array(), note: '源文件里没有可导出的表格行' };
    const built = buildXlsx(rows, { sheet: title.slice(0, 24) });
    return { ok: true, bytes: built.bytes, note: '工作表，' + built.rows + ' 行 × ' + built.cols + ' 列', rows: built.rows, cols: built.cols };
  }
  const html = kind === 'html' ? opts.text : markdownToHtml(opts.text, title);
  const exported = await htmlToPdf(html, { workDir: opts.workDir, binary: opts.binary });
  return { ok: exported.ok, bytes: exported.bytes, note: exported.note };
}

export interface ExtractOutcome {
  kind: SourceKind;
  text: string;
  rows?: string[][];
  note: string;
}

/** 读取 Office/PDF 文件正文：docx→Markdown、xlsx→二维表、pdf→文本（尽力而为） */
export function extractFromBytes(bytes: Uint8Array, name: string): ExtractOutcome {
  const kind = detectKind(name);
  if (kind === 'docx') {
    const read = readDocx(bytes);
    return { kind, text: read.markdown, note: read.note + '（' + read.paragraphs + ' 段 / ' + read.tables + ' 表）' };
  }
  if (kind === 'xlsx') {
    const read = readXlsx(bytes);
    return {
      kind,
      text: [read.header, ...read.rows].map((row) => row.join('\t')).join('\n'),
      rows: [read.header, ...read.rows],
      note: '工作表「' + read.sheet + '」共 ' + read.maxRows + ' 行 × ' + read.header.length + ' 列',
    };
  }
  if (kind === 'pptx') {
    const read = readPptx(bytes);
    return { kind, text: read.slides.map((s) => '# ' + s.title + '\n' + s.bullets.map((b) => '- ' + b).join('\n')).join('\n\n'), note: '演示文稿共 ' + read.slideCount + ' 页' };
  }
  if (kind === 'pdf') {
    const read = readPdfText(bytes);
    return { kind, text: read.text, note: read.note };
  }
  return { kind, text: '', note: '不支持读取该类型（当前支持 .docx / .xlsx / .pptx / .pdf）' };
}