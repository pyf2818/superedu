/**
 * 对话与文档共用的 Markdown → HTML：先整体转义再放行自己生成的白名单标签，
 * 模型输出永远不会被当成 HTML 直接塞进 DOM。
 * 覆盖真实出现过的结构：标题、有序/无序列表、表格、代码块（带语言）、引用、提示块、
 * 分割线、行内代码、粗体、斜体、删除线、链接（只放行 http/https）。
 * 关键词着色：正文/列表/表格里的重要词（数字、路径、结论词、风险词）自动上语义色，
 * 代码块与行内代码内部保持原样。
 */
import { applyHighlight } from './highlight.ts';

export interface MarkdownOptions {
  /** 代码块右上角挂复制按钮（对话流正文开启；文档预览保持原样不添按钮） */
  copy?: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 粗体/斜体/删除线/链接：在关键词着色之后放行，生成的标签属性不会被二次染色 */
function markup(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}

/** 行内：先按反引号切开（代码段原样放行，不做替换），其余片段先着色再放行标记 */
function inline(text: string): string {
  const parts = text.split('`');
  const out: string[] = [];
  parts.forEach((part, i) => {
    if (i % 2 === 1) out.push('<code>' + part + '</code>');
    else out.push(markup(applyHighlight(part)));
  });
  return out.join('');
}

interface Row { cells: string[] }

function tableHtml(rows: Row[]): string {
  const [head, ...body] = rows;
  if (!head) return '';
  const th = head.cells.map((cell) => '<th>' + inline(cell) + '</th>').join('');
  const trs = body
    .map((row) => '<tr>' + row.cells.map((cell) => '<td>' + inline(cell) + '</td>').join('') + '</tr>')
    .join('');
  return '<div class="md-tablewrap"><table><thead><tr>' + th + '</tr></thead><tbody>' + trs + '</tbody></table></div>';
}

function splitRow(line: string): string[] {
  return line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((cell) => cell.trim());
}

/** 引用块：内容以 ⚠️/💡/❗/📌 开头的是提示块，单独上色提示；普通引用保持淡色底 */
function quoteHtml(lines: string[]): string {
  const first = (lines[0] ?? '').trimStart();
  const tip = /^(⚠️|💡|❗|📌)\s*/.exec(first);
  const body = lines.map((line) => '<p>' + inline(line) + '</p>').join('');
  if (tip) {
    const text = lines.map((line) => line.replace(/^(⚠️|💡|❗|📌)\s*/, '')).join('');
    return '<div class="md-tip md-tip--' + (tip[1] === '💡' ? 'info' : tip[1] === '⚠️' ? 'warn' : tip[1] === '❗' ? 'danger' : 'note') + '"><p>' + inline(text) + '</p></div>';
  }
  return '<blockquote>' + body + '</blockquote>';
}

export function renderMarkdown(source: string, options: MarkdownOptions = {}): string {
  const lines = escapeHtml(source).split('\n');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let table: Row[] | null = null;
  let code: string[] | null = null;
  let codeLang = '';
  let quote: string[] | null = null;

  const closeList = (): void => {
    if (list) {
      out.push('</' + list + '>');
      list = null;
    }
  };
  const closeTable = (): void => {
    if (table) {
      out.push(tableHtml(table));
      table = null;
    }
  };
  const closeQuote = (): void => {
    if (quote) {
      out.push(quoteHtml(quote));
      quote = null;
    }
  };
  const closeAll = (): void => {
    closeList();
    closeTable();
    closeQuote();
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    // 代码块：围栏内的内容原样保留（已转义），语言写到 data-lang 供样式显示；
    // copy 开启时右上角多一个复制按钮（宿主组件做事件委托，渲染器保持纯函数）
    const fence = line.match(/^\s*```(\S*)\s*$/);
    if (fence) {
      closeAll();
      if (code) {
        const head = options.copy ? '<span class="md-code-copy"><button type="button" class="md-code-copy__btn">复制</button></span>' : '';
        out.push('<pre class="md-code"' + (codeLang ? ' data-lang="' + codeLang + '"' : '') + '>' + head + '<code>' + code.join('\n') + '</code></pre>');
        code = null;
        codeLang = '';
      } else {
        code = [];
        codeLang = fence[1] ?? '';
      }
      continue;
    }
    if (code) {
      code.push(raw);
      continue;
    }
    if (!line.trim()) {
      closeAll();
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      closeAll();
      const level = (heading[1] ?? '#').length;
      out.push('<h' + level + '>' + inline(heading[2] ?? '') + '</h' + level + '>');
      continue;
    }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      closeAll();
      out.push('<hr />');
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const cells = splitRow(line);
      if (cells.every((cell) => /^:?-{2,}:?$/.test(cell))) continue;
      closeList();
      closeQuote();
      table = [...(table ?? []), { cells }];
      continue;
    }
    closeTable();
    const quoted = line.match(/^\s*(?:&gt;|>)\s?(.*)$/);
    if (quoted) {
      closeList();
      quote = [...(quote ?? []), quoted[1] ?? ''];
      continue;
    }
    closeQuote();
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    if (bullet) {
      if (list !== 'ul') {
        closeList();
        out.push('<ul>');
        list = 'ul';
      }
      out.push('<li>' + inline(bullet[1] ?? '') + '</li>');
      continue;
    }
    const ordered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ordered) {
      if (list !== 'ol') {
        closeList();
        out.push('<ol>');
        list = 'ol';
      }
      out.push('<li>' + inline(ordered[1] ?? '') + '</li>');
      continue;
    }
    closeList();
    out.push('<p>' + inline(line) + '</p>');
  }
  closeAll();
  if (code) {
    const head = options.copy ? '<span class="md-code-copy"><button type="button" class="md-code-copy__btn">复制</button></span>' : '';
    out.push('<pre class="md-code">' + head + '<code>' + code.join('\n') + '</code></pre>');
  }
  return out.join('\n');
}

/** 摘要：把 Markdown 压成一行纯文本，给列表行做二次信息 */
export function plainText(source: string, limit = 120): string {
  const text = source
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*`|-]/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > limit ? text.slice(0, limit) + '…' : text;
}