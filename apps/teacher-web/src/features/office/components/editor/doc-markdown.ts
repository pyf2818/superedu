/**
 * 富文本（contenteditable DOM）→ Markdown：Word 式编辑器直接写页面，保存仍走 Markdown。
 * 只覆盖工具栏能产生的结构和 renderMarkdown 认识的结构，避免写出渲染不回来的语法。
 */
const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'TABLE', 'HR', 'SECTION', 'ARTICLE']);

function inline(node: Node): string {
  if (node.nodeType === 3) return (node.textContent ?? '').replace(/\u00a0/g, ' ');
  if (node.nodeType !== 1) return '';
  const el = node as HTMLElement;
  const tag = el.tagName;
  if (tag === 'BR') return '\n';
  const inner = Array.from(el.childNodes).map(inline).join('');
  if (!inner.trim()) return inner;
  if (tag === 'STRONG' || tag === 'B') return '**' + inner + '**';
  if (tag === 'EM' || tag === 'I') return '*' + inner + '*';
  if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') return '~~' + inner + '~~';
  if (tag === 'CODE') return '`' + inner + '`';
  if (tag === 'A') {
    const href = el.getAttribute('href') ?? '';
    return /^https?:\/\//i.test(href) ? '[' + inner + '](' + href + ')' : inner;
  }
  // execCommand 在部分浏览器里改用带内联样式的 <span> 表达加粗/斜体
  const style = el.getAttribute('style') ?? '';
  if (style) {
    if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(style) && tag !== 'H1' && tag !== 'H2' && tag !== 'H3' && tag !== 'H4') return '**' + inner + '**';
    if (/font-style\s*:\s*italic/i.test(style)) return '*' + inner + '*';
  }
  return inner;
}

function inlineOf(el: Element): string {
  return Array.from(el.childNodes).map(inline).join('');
}

function cell(text: string): string {
  return text.replace(/\n+/g, ' ').replace(/\|/g, '｜').trim();
}

function tableMd(el: Element): string[] {
  const rows = Array.from(el.querySelectorAll('tr')).map((tr) => Array.from(tr.children).map((c) => cell(inlineOf(c))));
  if (!rows.length) return [];
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]): string[] => [...r, ...Array.from({ length: width - r.length }, () => '')];
  const out = ['| ' + pad(rows[0] ?? []).join(' | ') + ' |', '| ' + Array.from({ length: width }, () => '---').join(' | ') + ' |'];
  for (const row of rows.slice(1)) out.push('| ' + pad(row).join(' | ') + ' |');
  return out;
}

function blocks(node: Node): string[] {
  const out: string[] = [];
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) {
      const text = (child.textContent ?? '').replace(/\u00a0/g, ' ').trim();
      if (text) out.push(text);
      continue;
    }
    if (child.nodeType !== 1) continue;
    const el = child as HTMLElement;
    const tag = el.tagName;
    if (/^H[1-6]$/.test(tag)) {
      out.push('#'.repeat(Number(tag[1])) + ' ' + inlineOf(el).trim());
      continue;
    }
    if (tag === 'P' || tag === 'DIV') {
      if (Array.from(el.children).some((c) => BLOCK.has(c.tagName))) {
        out.push(...blocks(el));
        continue;
      }
      const text = inlineOf(el).trim();
      if (text) out.push(text);
      continue;
    }
    if (tag === 'UL' || tag === 'OL') {
      const items = Array.from(el.children).filter((c) => c.tagName === 'LI');
      items.forEach((li, i) => {
        const text = inlineOf(li).trim();
        out.push((tag === 'OL' ? i + 1 + '. ' : '- ') + text);
      });
      continue;
    }
    if (tag === 'BLOCKQUOTE') {
      out.push(...blocks(el).map((line) => '> ' + line));
      continue;
    }
    if (tag === 'PRE') {
      out.push('```\n' + (el.textContent ?? '').replace(/\u00a0/g, ' ') + '\n```');
      continue;
    }
    if (tag === 'HR') {
      out.push('---');
      continue;
    }
    if (tag === 'TABLE') {
      out.push(...tableMd(el));
      continue;
    }
    if (tag === 'BR') continue;
    const text = inline(el).trim();
    if (text) out.push(text);
  }
  return out;
}

/** 把编辑区 DOM 序列化回 Markdown（块之间用换行分隔，空行折叠） */
export function htmlToMarkdown(root: Node): string {
  return blocks(root)
    .flatMap((block) => block.split('\n'))
    .map((line) => line.replace(/\s+$/, ''))
    .filter((line, i, all) => line.trim() || (i > 0 && all[i - 1]?.trim()))
    .join('\n')
    .trim();
}
