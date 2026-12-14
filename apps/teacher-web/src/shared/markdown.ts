/**
 * 极简 Markdown → HTML：只覆盖教案/纪要里真实出现的结构（标题、列表、表格、代码、粗体、链接）。
 * 先整体转义再放行白名单标签，避免把模型输出直接塞进 innerHTML。
 */
function escape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 行内：`code`、**粗体**、[文字](链接)；链接只放行 http/https */
function inline(text: string): string {
  return text
    .replace(/`([^`]+)`/g, (_m, code: string) => '<code>' + code + '</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}

interface Row { cells: string[] }

function tableHtml(rows: Row[]): string {
  const [head, ...body] = rows;
  if (!head) return '';
  const th = head.cells.map((cell) => '<th>' + inline(cell) + '</th>').join('');
  const trs = body.map((row) => '<tr>' + row.cells.map((cell) => '<td>' + inline(cell) + '</td>').join('') + '</tr>').join('');
  return '<table><thead><tr>' + th + '</tr></thead><tbody>' + trs + '</tbody></table>';
}

function splitRow(line: string): string[] {
  return line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((cell) => cell.trim());
}

export function renderMarkdown(source: string): string {
  const lines = escape(source).split('\n');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let table: Row[] | null = null;
  let code: string[] | null = null;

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

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (/^\s*```/.test(line)) {
      closeList();
      closeTable();
      if (code) {
        out.push('<pre><code>' + code.join('\n') + '</code></pre>');
        code = null;
      } else {
        code = [];
      }
      continue;
    }
    if (code) {
      code.push(raw);
      continue;
    }
    if (!line.trim()) {
      closeList();
      closeTable();
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      closeList();
      closeTable();
      const marks = heading[1] ?? '#';
      const level = marks.length;
      out.push('<h' + level + '>' + inline(heading[2] ?? '') + '</h' + level + '>');
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const cells = splitRow(line);
      if (cells.every((cell) => /^:?-{2,}:?$/.test(cell))) continue;
      closeList();
      table = [...(table ?? []), { cells }];
      continue;
    }
    closeTable();
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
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
  closeList();
  closeTable();
  if (code) out.push('<pre><code>' + code.join('\n') + '</code></pre>');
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