/** Markdown 结构化：讲义/教案都先解析成块，再由各格式的写入器决定怎么落进 docx/pptx/pdf */

export type MdBlockKind = 'h1' | 'h2' | 'h3' | 'para' | 'bullet' | 'quote' | 'code' | 'table';

export interface MdBlock {
  kind: MdBlockKind;
  text: string;
  /** 仅 kind=table 时有值 */
  rows?: string[][];
}

function splitRow(line: string): string[] {
  return line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((cell) => cell.trim());
}

function isDivider(line: string): boolean {
  return /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line) && line.includes('-');
}

/** 逐行解析：只认标题、列表、引用、代码块、表格与普通段落，不猜更多语法 */
export function parseMarkdown(markdown: string): MdBlock[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const blocks: MdBlock[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let tableLines: string[] = [];

  const flushTable = (): void => {
    if (tableLines.length >= 2) {
      const header = splitRow(tableLines[0] ?? '');
      const body = tableLines.slice(1).filter((l) => !isDivider(l)).map(splitRow);
      blocks.push({ kind: 'table', text: header.join(' / '), rows: [header, ...body] });
    } else if (tableLines.length) {
      for (const line of tableLines) blocks.push({ kind: 'para', text: line.trim() });
    }
    tableLines = [];
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (line.trim().startsWith('```')) {
      flushTable();
      if (inCode) {
        blocks.push({ kind: 'code', text: codeLines.join('\n') });
        codeLines = [];
      }
      inCode = !inCode;
      continue;
    }
    if (inCode) { codeLines.push(raw); continue; }
    if (line.trim().startsWith('|')) { tableLines.push(line); continue; }
    flushTable();
    const text = line.trim();
    if (!text) continue;
    if (text.startsWith('### ')) blocks.push({ kind: 'h3', text: text.slice(4).trim() });
    else if (text.startsWith('## ')) blocks.push({ kind: 'h2', text: text.slice(3).trim() });
    else if (text.startsWith('# ')) blocks.push({ kind: 'h1', text: text.slice(2).trim() });
    else if (/^[-*+]\s+/.test(text)) blocks.push({ kind: 'bullet', text: text.replace(/^[-*+]\s+/, '') });
    else if (/^\d+[.)]\s+/.test(text)) blocks.push({ kind: 'bullet', text: text.replace(/^\d+[.)]\s+/, '') });
    else if (text.startsWith('> ')) blocks.push({ kind: 'quote', text: text.slice(2).trim() });
    else blocks.push({ kind: 'para', text });
  }
  flushTable();
  if (codeLines.length) blocks.push({ kind: 'code', text: codeLines.join('\n') });

  return blocks.filter((b) => b.kind === 'table' ? (b.rows ?? []).length > 0 : b.text.trim() !== '');
}

/** 行内 Markdown 清理：写入 Office 文档时不留 ** 与 ` 记号 */
export function inlineText(text: string): string {
  return text
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]*)\*\*/g, '$1')
    .replace(/\*([^*]*)\*/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
}

/** 取标题旁证：首个 h1 作为文档标题，正文去掉它避免重复 */
export function splitTitle(blocks: MdBlock[], fallback: string): { title: string; blocks: MdBlock[] } {
  const index = blocks.findIndex((b) => b.kind === 'h1');
  if (index < 0) return { title: fallback, blocks };
  const title = blocks[index]?.text ?? fallback;
  return { title, blocks: blocks.filter((_b, i) => i !== index) };
}