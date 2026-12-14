/**
 * 统一渲染入口：Markdown → HTML / DOCX / PPTX / XLSX / PDF，并作为「产物导出」的唯一分派处。
 *
 * 为什么单独一层：排版规则（字号、页边距、表格样式）必须只有一处，
 * 否则「文稿预览」「导出 PDF」「命令行生成」三处会慢慢长出三套不一样的版面。
 * 转换内核在 agent-runtime（内核工具 office.export 与 HTTP 导出共用同一份 convertText），
 * 本层只做服务侧的格式分派、可导出清单与交付文件名，避免路由各自判断扩展名。
 * PDF 交给真实浏览器打印（Page.printToPDF），本机没有浏览器时如实失败，不产出空壳文件。
 */
import {
  buildDocx, convertText, detectKind, exportableFormats, markdownToHtml, OFFICE_FORMATS,
  type OfficeFormat, type SourceKind,
} from '../../../agent-runtime/src/index.ts';
import type { BrowserBinary } from '../../../agent-runtime/src/tools/browser/cdp.ts';
import { htmlToPdf, type PdfExportResult } from '../../../agent-runtime/src/tools/office/pdf.ts';

/** 路由与前端共用同一套格式枚举，避免各处自造字符串联合 */
export type { OfficeFormat, SourceKind };

export type RenderFormat = 'html' | 'docx' | 'pdf';

export interface RenderRequest {
  markdown: string;
  title?: string;
  /** 工作目录：PDF 打印需要临时 profile 与页面文件落盘 */
  workDir: string;
  formats?: RenderFormat[];
  env?: Record<string, string | undefined>;
}

export interface RenderResult {
  html: string;
  docx?: Uint8Array;
  pdf?: PdfExportResult;
}

/** 从文件名判断该走哪条渲染路线（导出按钮与 CLI 共用，避免各自判断扩展名） */
export function formatOf(fileName: string): RenderFormat | undefined {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.pdf')) return 'pdf';
  return undefined;
}

export async function render(request: RenderRequest): Promise<RenderResult> {
  const title = request.title ?? '未命名文稿';
  const formats = request.formats ?? ['html'];
  const html = markdownToHtml(request.markdown, title);
  const result: RenderResult = { html };
  if (formats.includes('docx')) result.docx = buildDocx(request.markdown, { title }).bytes;
  if (formats.includes('pdf')) result.pdf = await htmlToPdf(html, { workDir: request.workDir, env: request.env });
  return result;
}

/** 一次请求里若含 pdf/docx，返回可交付文件名清单（产物登记用） */
export function deliverableNames(title: string, formats: RenderFormat[]): string[] {
  return formats.map((format) => title.replace(/[\\/:*?"<>|]/g, '_') + '.' + format);
}

/** 源文件类型（md / html / table / office / pdf），供路由与前端显示「这是什么产物」 */
export function exportKindOf(fileName: string): SourceKind {
  return detectKind(fileName);
}

/** 这个源文件能导出成哪些格式：空数组表示只能原样下载（如已是 docx） */
export function exportTargetsOf(fileName: string): OfficeFormat[] {
  return exportableFormats(detectKind(fileName));
}

/** 导出件名：源文件基名 + 目标扩展名，非法文件名字符替换为下划线（避免写盘失败） */
export function deliverableName(source: string, format: string): string {
  const base = source.replace(/\.[^.]+$/, '') || '导出件';
  return base.replace(/[\\/:*?"<>|]/g, '_') + '.' + format.toLowerCase();
}

export interface ExportRequest {
  /** 源文件名（产物目录里的名字，用于判断类型与生成导出件名） */
  source: string;
  /** 源文件正文（文本类） */
  text: string;
  /** 目标格式：docx / pdf / pptx / xlsx */
  format: string;
  title?: string;
  workDir: string;
  binary?: BrowserBinary | null;
}

export type ExportErrorCode = 'bad_format' | 'unsupported_convert' | 'export_failed';

export interface ExportOutcome {
  ok: boolean;
  fileName: string;
  bytes: Uint8Array;
  note: string;
  /** 该源文件当前可用的导出格式（失败时回给前端做按钮收敛） */
  allowed: OfficeFormat[];
  /** 失败原因分类：调用方据此回 400 / 502，不必再自己猜 */
  code?: ExportErrorCode;
  rows?: number;
  cols?: number;
}

/**
 * 导出一份产物：先按源文件类型收敛可用格式，再交给转换内核出字节。
 * 返回的 note 是给人看的中文说明（成功说清产物规模，失败说清为什么不行）。
 */
export async function exportArtifact(request: ExportRequest): Promise<ExportOutcome> {
  const format = String(request.format ?? '').trim().toLowerCase();
  const kind = detectKind(request.source);
  const allowed = exportableFormats(kind);
  const empty = new Uint8Array();
  if (!OFFICE_FORMATS.includes(format as OfficeFormat)) {
    return { ok: false, code: 'bad_format', fileName: '', bytes: empty, allowed, note: '不支持的导出格式：' + (format || '（空）') + '（可用 ' + OFFICE_FORMATS.join('/') + '）' };
  }
  if (!allowed.includes(format as OfficeFormat)) {
    const reason = allowed.length === 0
      ? '「' + kind + '」是原生格式，不参与二次导出（可原样下载）'
      : '「' + kind + '」源文件只能导出为：' + allowed.join('/');
    return { ok: false, code: 'unsupported_convert', fileName: '', bytes: empty, allowed, note: reason };
  }
  const fileName = deliverableName(request.source, format);
  const converted = await convertText({
    text: request.text,
    name: request.source,
    format: format as OfficeFormat,
    title: request.title || fileName.replace(/\.[^.]+$/, ''),
    workDir: request.workDir,
    binary: request.binary,
  });
  if (!converted.ok) {
    return { ok: false, code: 'export_failed', fileName: '', bytes: empty, allowed, note: converted.note };
  }
  return { ok: true, fileName, bytes: converted.bytes, note: converted.note, allowed, rows: converted.rows, cols: converted.cols };
}