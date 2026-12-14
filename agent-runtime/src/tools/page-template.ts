/** 课件渲染：Markdown -> 单文件 HTML 幻灯片（含知识结构图、进度条、键盘翻页、引用页） */
import type { Citation } from '../../../packages/sdk/src/index.ts';

export interface CoursewareOptions { title: string; content: string; pages: number; theme: string; evidence: Citation[] }
interface Slide { heading: string; html: string }

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function inline(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

export function mdToHtml(md: string): string {
  const out: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) { out.push('<ul>' + list.join('') + '</ul>'); list = []; }
  };
  for (const raw of md.split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) { flush(); continue; }
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    if (bullet) { list.push('<li>' + inline(bullet[1] ?? '') + '</li>'); continue; }
    flush();
    const head = line.match(/^(#{1,4})\s+(.*)$/);
    if (head) {
      const level = (head[1] ?? '#').length + 1;
      out.push('<h' + level + '>' + inline(head[2] ?? '') + '</h' + level + '>');
      continue;
    }
    if (/^-{3,}$/.test(line.trim())) { out.push('<hr />'); continue; }
    if (line.startsWith('> ')) { out.push('<blockquote>' + inline(line.slice(2)) + '</blockquote>'); continue; }
    out.push('<p>' + inline(line) + '</p>');
  }
  flush();
  return out.join('\n');
}

function splitSlides(content: string): Slide[] {
  const byH2 = collectSlides(content, /^##\s+(.*)$/);
  if (byH2.length > 1) return byH2;
  // 没有二级标题（或只有一段）：退一步用一级标题分页，首行常是文档标题
  const byH1 = collectSlides(content, /^#\s+(.*)$/);
  if (byH1.length > 1) return byH1;
  // 连标题都没有：按段落切块，每块不超过 12 行，保证正文不为空
  const lines = content.split('\n');
  const chunks: Slide[] = [];
  for (let i = 0; i < lines.length; i += 12) {
    const body = lines.slice(i, i + 12).join('\n').trim();
    if (body) chunks.push({ heading: '第 ' + (chunks.length + 1) + ' 页', html: mdToHtml(body) });
  }
  if (chunks.length) return chunks;
  return byH2.length ? byH2 : [{ heading: '正文', html: '<p>（暂无正文：没有收到可用的 Markdown 内容）</p>' }];
}

function collectSlides(content: string, headingRe: RegExp): Slide[] {
  const slides: Slide[] = [];
  let heading = '导入';
  let buffer: string[] = [];
  const push = () => {
    const body = buffer.join('\n').trim();
    if (body) slides.push({ heading, html: mdToHtml(body) });
    buffer = [];
  };
  for (const raw of content.split('\n')) {
    const hit = raw.match(headingRe);
    if (hit) { push(); heading = (hit[1] ?? '小节').trim(); continue; }
    buffer.push(raw);
  }
  push();
  return slides;
}

function diagram(headings: string[]): string {
  const items = headings.slice(0, 6);
  const width = Math.max(300, 120 + items.length * 132);
  const parts = items.map((h, i) => {
    const x = 24 + i * 132;
    const box = '<rect x="' + x + '" y="52" width="112" height="54" rx="10" class="box" />'
      + '<text x="' + (x + 56) + '" y="84" text-anchor="middle" class="label">' + escapeHtml(h.slice(0, 10)) + '</text>';
    const arrow = i < items.length - 1
      ? '<path d="M' + (x + 114) + ' 79 L' + (x + 128) + ' 79" class="line" marker-end="url(#ar)" />'
      : '';
    return box + arrow;
  });
  return '<svg class="viz" viewBox="0 0 ' + width + ' 140" role="img" aria-label="本节知识结构">'
    + '<defs><marker id="ar" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">'
    + '<path d="M0 0 L10 5 L0 10 z" class="arrow" /></marker></defs>' + parts.join('') + '</svg>';
}

function deck(title: string, slides: Slide[], evidence: Citation[], theme: string): string {
  const nodes = slides.map((s, i) => '<section class="slide"' + (i === 0 ? ' data-active="1"' : '') + '>'
    + '<p class="step">第 ' + (i + 1) + ' / ' + slides.length + ' 页</p>'
    + '<h2>' + escapeHtml(s.heading) + '</h2>' + s.html + '</section>').join('\n');
  const nav = slides.map((s, i) => {
    const label = escapeHtml(s.heading.slice(0, 12));
    return '<button type="button" class="dot" data-goto="' + i + '">' + label + '</button>';
  }).join('');
  const refs = evidence.length
    ? '<section class="slide"><p class="step">参考来源</p><h2>引用与出处</h2><ul>'
      + evidence.map((c) => {
        const page = typeof c.page === 'number' ? '（第 ' + c.page + ' 页）' : '';
        return '<li>' + escapeHtml(c.docTitle) + page + '：' + escapeHtml(c.snippet.slice(0, 80)) + '</li>';
      }).join('') + '</ul></section>'
    : '';
  return [
    '<!DOCTYPE html>',
    '<html lang="zh-CN" data-theme="' + escapeHtml(theme) + '">',
    '<head>',
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<title>' + escapeHtml(title) + '</title>',
    STYLE,
    '</head>',
    '<body>',
    '<header class="bar">',
    '<div><p class="kicker">教学课件 · 教学 Agent 生成</p><h1>' + escapeHtml(title) + '</h1></div>',
    '<div class="acts"><button type="button" class="btn" data-theme-toggle="1">深浅色</button>',
    '<button type="button" class="btn" data-print="1">打印</button></div>',
    '</header>',
    '<div class="progress"><span data-progress="1"></span></div>',
    '<main class="stage">' + diagram(slides.map((s) => s.heading)) + nodes + refs + '</main>',
    '<footer class="nav"><button type="button" class="btn" data-prev="1">上一页</button>',
    '<div class="dots">' + nav + '</div>',
    '<button type="button" class="btn" data-next="1">下一页</button></footer>',
    SCRIPT,
    '</body>',
    '</html>',
  ].join('\n');
}

export function renderCourseware(opts: CoursewareOptions): string {
  const slides = splitSlides(opts.content);
  return deck(opts.title, slides, opts.evidence, opts.theme);
}

const STYLE = [
  '<style>',
  ':root { --bg:#fbfbfa; --card:#ffffff; --text:#1b1f24; --muted:#5b6573; --line:#e6e8ec; --primary:#2f7d54; --soft:#e8f3ec; }',
  '[data-theme="dark"] { --bg:#14171a; --card:#1c2024; --text:#e8eaed; --muted:#9aa4b0; --line:#2b3036; --primary:#63b98a; --soft:#1e2c24; }',
  '@media (prefers-color-scheme: dark) { :root[data-theme="auto"] { --bg:#14171a; --card:#1c2024; --text:#e8eaed; --muted:#9aa4b0; --line:#2b3036; --primary:#63b98a; --soft:#1e2c24; } }',
  '* { box-sizing: border-box; }',
  'body { margin:0; background:var(--bg); color:var(--text); font:16px/1.7 system-ui, "Microsoft YaHei", sans-serif; }',
  '.bar { display:flex; justify-content:space-between; align-items:flex-end; gap:16px; padding:24px 28px 14px; border-bottom:1px solid var(--line); }',
  '.kicker { margin:0 0 4px; font-size:12px; letter-spacing:.1em; color:var(--primary); }',
  'h1 { margin:0; font-size:24px; }',
  '.acts { display:flex; gap:8px; }',
  '.btn { padding:7px 12px; border:1px solid var(--line); background:var(--card); color:var(--text); border-radius:8px; cursor:pointer; font-size:13px; }',
  '.btn:hover { border-color:var(--primary); color:var(--primary); }',
  '.progress { height:3px; background:var(--line); }',
  '.progress span { display:block; height:100%; width:0; background:var(--primary); transition:width .25s ease; }',
  '.stage { max-width:920px; margin:0 auto; padding:22px 28px 90px; }',
  '.slide { display:none; background:var(--card); border:1px solid var(--line); border-radius:14px; padding:26px 28px; }',
  '[data-active="1"] { display:block; }',
  '.step { margin:0 0 6px; font-size:12px; color:var(--muted); }',
  '.slide h2 { margin:0 0 14px; font-size:22px; }',
  'li { margin:5px 0; }',
  'blockquote { margin:14px 0; padding:10px 14px; background:var(--soft); border-left:3px solid var(--primary); }',
  'code { background:var(--soft); padding:2px 5px; border-radius:5px; }',
  '.viz { width:100%; height:auto; margin-bottom:18px; }',
  '.box { fill:var(--soft); stroke:var(--primary); stroke-width:1.4; }',
  '.label { fill:var(--text); font-size:13px; }',
  '.line { stroke:var(--primary); stroke-width:1.6; }',
  '.arrow { fill:var(--primary); }',
  '.nav { position:fixed; left:0; right:0; bottom:0; display:flex; justify-content:space-between; align-items:center; gap:12px; padding:10px 20px; background:var(--card); border-top:1px solid var(--line); }',
  '.dots { display:flex; gap:6px; overflow:auto; }',
  '.dot { padding:5px 9px; border:1px solid var(--line); background:transparent; color:var(--muted); border-radius:999px; font-size:12px; cursor:pointer; white-space:nowrap; }',
  '.dot[data-on="1"] { border-color:var(--primary); color:var(--primary); background:var(--soft); }',
  '@media print { .nav, .progress, .acts { display:none; } .slide { display:block !important; page-break-after:always; } }',
  '</style>',
].join('\n');

const SCRIPT = [
  "<script>",
  "  (function () {",
  "    var slides = Array.prototype.slice.call(document.querySelectorAll('.slide'));",
  "    var dots = Array.prototype.slice.call(document.querySelectorAll('.dot'));",
  "    var bar = document.querySelector('[data-progress]');",
  "    var index = 0;",
  "    function render() {",
  "      slides.forEach(function (el, i) { if (i === index) { el.setAttribute('data-active', '1'); } else { el.removeAttribute('data-active'); } });",
  "      dots.forEach(function (el, i) { if (i === index) { el.setAttribute('data-on', '1'); } else { el.removeAttribute('data-on'); } });",
  "      if (bar) { bar.style.width = (slides.length ? ((index + 1) / slides.length) * 100 : 0) + '%'; }",
  "    }",
  "    function go(step) { index = Math.min(Math.max(index + step, 0), slides.length - 1); render(); }",
  "    document.addEventListener('keydown', function (e) {",
  "      if (e.key === 'ArrowRight' || e.key === ' ') { go(1); }",
  "      if (e.key === 'ArrowLeft') { go(-1); }",
  "    });",
  "    dots.forEach(function (el) { el.addEventListener('click', function () { index = Number(el.getAttribute('data-goto')) || 0; render(); }); });",
  "    var prev = document.querySelector('[data-prev]'); if (prev) { prev.addEventListener('click', function () { go(-1); }); }",
  "    var next = document.querySelector('[data-next]'); if (next) { next.addEventListener('click', function () { go(1); }); }",
  "    var printBtn = document.querySelector('[data-print]'); if (printBtn) { printBtn.addEventListener('click', function () { window.print(); }); }",
  "    var toggle = document.querySelector('[data-theme-toggle]');",
  "    if (toggle) { toggle.addEventListener('click', function () {",
  "      var root = document.documentElement;",
  "      var now = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';",
  "      root.setAttribute('data-theme', now);",
  "    }); }",
  "    render();",
  "  })();",
  "</script>",
].join('\n');
