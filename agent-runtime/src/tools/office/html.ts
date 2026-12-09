/** Markdown → 单页 HTML：导出 PDF 时先用它排版，浏览器打印出来的分页与字号更符合阅读习惯 */
import { inlineText, parseMarkdown, type MdBlock } from './markdown.ts';

const STYLE = [
  '@page { size: A4; margin: 18mm 16mm; }',
  'body { font-family: "Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif; font-size: 12pt; line-height: 1.7; color: #1b1f24; margin: 0; }',
  'h1 { font-size: 20pt; margin: 0 0 10mm; padding-bottom: 3mm; border-bottom: 2px solid #1b1f24; }',
  'h2 { font-size: 15pt; margin: 8mm 0 3mm; }',
  'h3 { font-size: 13pt; margin: 6mm 0 2mm; }',
  'p { margin: 0 0 3mm; }',
  'ul, ol { margin: 0 0 3mm; padding-left: 7mm; }',
  'li { margin: 0 0 1.5mm; }',
  'blockquote { margin: 0 0 4mm; padding: 2mm 4mm; border-left: 3px solid #b9c0c8; color: #4b5560; background: #f6f7f9; }',
  'pre { font-family: Consolas, monospace; font-size: 10pt; background: #f6f7f9; padding: 3mm; overflow-wrap: anywhere; white-space: pre-wrap; }',
  'table { border-collapse: collapse; width: 100%; margin: 0 0 4mm; font-size: 10.5pt; }',
  'th, td { border: 1px solid #c6ccd3; padding: 1.6mm 2.4mm; text-align: left; }',
  'th { background: #eef1f4; }',
].join('\n');

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderBlocks(blocks: MdBlock[]): string {
  const out: string[] = [];
  let inList = false;
  const closeList = (): void => { if (inList) { out.push('</ul>'); inList = false; } };

  for (const block of blocks) {
    if (block.kind === 'bullet') {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push('<li>' + escapeHtml(inlineText(block.text)) + '</li>');
      continue;
    }
    closeList();
    const text = escapeHtml(inlineText(block.text));
    if (block.kind === 'h1') out.push('<h1>' + text + '</h1>');
    else if (block.kind === 'h2') out.push('<h2>' + text + '</h2>');
    else if (block.kind === 'h3') out.push('<h3>' + text + '</h3>');
    else if (block.kind === 'quote') out.push('<blockquote>' + text + '</blockquote>');
    else if (block.kind === 'code') out.push('<pre>' + escapeHtml(block.text) + '</pre>');
    else if (block.kind === 'table') {
      const rows = block.rows ?? [];
      const head = rows[0] ?? [];
      out.push('<table><thead><tr>' + head.map((c) => '<th>' + escapeHtml(inlineText(c)) + '</th>').join('') + '</tr></thead><tbody>'
        + rows.slice(1).map((cells) => '<tr>' + cells.map((c) => '<td>' + escapeHtml(inlineText(c)) + '</td>').join('') + '</tr>').join('')
        + '</tbody></table>');
    } else out.push('<p>' + text + '</p>');
  }
  closeList();
  return out.join('\n');
}

export function markdownToHtml(markdown: string, title: string): string {
  const blocks = parseMarkdown(markdown);
  return '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<title>' + escapeHtml(title) + '</title>\n<style>\n'
    + STYLE + '\n</style>\n</head>\n<body>\n' + renderBlocks(blocks) + '\n</body>\n</html>\n';
}