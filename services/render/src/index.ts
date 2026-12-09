/**
 * 统一渲染入口：Markdown → HTML / DOCX / PDF。
 *
 * 为什么单独一层：排版规则（字号、页边距、表格样式）必须只有一处，
 * 否则「文稿预览」「导出 PDF」「命令行生成」三处会慢慢长出三套不一样的版面。
 * PDF 交给真实浏览器打印（Page.printToPDF），本机没有浏览器时如实失败，不产出空壳文件。
 */
import { buildDocx } from '../../../agent-runtime/src/tools/office/docx.ts';
import { markdownToHtml } from '../../../agent-runtime/src/tools/office/html.ts';
import { htmlToPdf, type PdfExportResult } from '../../../agent-runtime/src/tools/office/pdf.ts';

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