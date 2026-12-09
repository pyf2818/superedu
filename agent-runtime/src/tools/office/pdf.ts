/**
 * PDF 导出：不在 Node 里手写 PDF，而是让真实浏览器排版后打印（Page.printToPDF）。
 * 这样页边距、分页、字体、背景色都由浏览器自己决定，与「打印成 PDF」的结果一致。
 */
import { join } from 'node:path';
import type { BrowserBinary } from '../browser/cdp.ts';
import {
  closeTarget, connectCdp, findBrowser, launchBrowser, openTarget, printHtmlToPdf, withBrowserLock,
} from '../browser/cdp.ts';

export interface PdfExportResult {
  ok: boolean;
  bytes: Uint8Array;
  browser: string;
  pages: number;
  note: string;
}

export function countPdfPages(bytes: Uint8Array): number {
  const text = Buffer.from(bytes).toString('latin1');
  return (text.match(/\/Type\s*\/Page[^s]/g) ?? []).length || (text.includes('/Type /Pages') ? 1 : 0);
}

/** 把一段 HTML 打印成 PDF；浏览器不可用时如实失败，不产出空壳文件 */
export async function htmlToPdf(
  html: string,
  opts: { workDir: string; binary?: BrowserBinary | null; env?: Record<string, string | undefined> },
): Promise<PdfExportResult> {
  const binary = opts.binary ?? findBrowser(opts.env ?? process.env);
  if (!binary) {
    return { ok: false, bytes: new Uint8Array(), browser: '', pages: 0, note: '本机未检测到可用于导出 PDF 的浏览器（可用 SUPEREDU_BROWSER_PATH 指定）' };
  }
  return withBrowserLock(async () => {
    const browser = await launchBrowser({ profileDir: join(opts.workDir, 'channel', 'profile'), binary });
    let targetId = '';
    try {
      const target = await openTarget(browser.port, 'about:blank');
      targetId = target.targetId;
      const session = await connectCdp(target.wsUrl);
      try {
        const bytes = await printHtmlToPdf(session, html, { timeoutMs: 60000 });
        const pages = countPdfPages(bytes);
        return {
          ok: bytes.length > 1024,
          bytes,
          browser: browser.version,
          pages,
          note: bytes.length > 1024
            ? '由 ' + browser.version + ' 真实排版打印，' + pages + ' 页'
            : '浏览器返回的 PDF 过小（' + bytes.length + ' 字节），按失败处理',
        };
      } finally {
        session.close();
      }
    } finally {
      if (targetId) await closeTarget(browser.port, targetId);
      await browser.close();
    }
  });
}