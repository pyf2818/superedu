/**
 * 对话与文档共用的 Markdown → HTML：先整体转义再放行自己生成的白名单标签，
 * 模型输出永远不会被当成 HTML 直接塞进 DOM。
 * 覆盖真实出现过的结构：标题、有序/无序列表、表格、代码块（带语言）、引用、分割线、
 * 行内代码、粗体、斜体、删除线、链接（只放行 http/https）。
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 行内标记：顺序很重要——先处理代码，避免把代码里的星号当强调 */
function inline(text: string): string {
  return text
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}

interface Row { cells: string[] }

function tableHtml(rows: Row[]): string {
  const [head, ...body] = rows;
  if (!head) return '';
  const th = head.cells.map((cell) => '<th>' + inline(cell) + '</th>').join('');
  const trs = body
    .map((row) => '<tr>' + row.cells.map((cell) => '<td>' + inline(cell) + '</td>').join('') + '</tr>')
    .join('');
  return '<table><thead><tr>' + th + '</tr></thead><tbody>' + trs + '</tbody></table>';
}

function splitRow(line: string): string[] {
  return line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((cell) => cell.trim());
}

export function renderMarkdown(source: string): string {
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
      out.push('<blockquote>' + quote.map((line) => '<p>' + inline(line) + '</p>').join('') + '</blockquote>');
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
    // 代码块：围栏内的内容原样保留（已转义），语言写到 data-lang 供样式显示
    const fence = line.match(/^\s*```(\S*)\s*$/);
    if (fence) {
      closeAll();
      if (code) {
        out.push('<pre class="md-code"' + (codeLang ? ' data-lang="' + codeLang + '"' : '') + '><code>' + code.join('\n') + '</code></pre>');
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
  if (code) out.push('<pre class="md-code"><code>' + code.join('\n') + '</code></pre>');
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