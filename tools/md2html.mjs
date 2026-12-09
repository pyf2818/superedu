#!/usr/bin/env node
/**
 * md2html.mjs — 把产品设计研发方案 Markdown 构建为自带深浅主题的可阅读 HTML。
 * 无第三方依赖：自实现 Markdown 子集解析（标题/列表/表格/代码块/引用/加粗/行内码/链接/分割线/任务清单）。
 * 用法: node tools/md2html.mjs <input.md> <output.html> "<文档标题>"
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const [input, output, docTitle = '文档'] = process.argv.slice(2);
if (!input || !output) {
  console.error('用法: node md2html.mjs <input.md> <output.html> "<标题>"');
  process.exit(1);
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function inline(s) {
  let t = esc(s);
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return t;
}

function slug(s, i) {
  return 'h-' + i + '-' + s.replace(/[^\w\u4e00-\u9fa5]+/g, '-').slice(0, 40);
}

const src = readFileSync(input, 'utf8').replace(/\r\n/g, '\n').split('\n');
const out = [];
const toc = [];
let i = 0;
let hCount = 0;
let inCode = false;

const closeList = (stack) => {
  while (stack.length) out.push(`</${stack.pop()}>`);
};
const listStack = [];

while (i < src.length) {
  const line = src[i];

  // 代码块
  if (/^\s*```/.test(line)) {
    if (!inCode) {
      inCode = true;
      closeList(listStack);
      const lang = line.replace(/^\s*```/, '').trim();
      out.push(`<pre class="code"${lang ? ` data-lang="${esc(lang)}"` : ''}><code>`);
    } else {
      inCode = false;
      out.push('</code></pre>');
    }
    i++;
    continue;
  }
  if (inCode) {
    out.push(esc(line));
    i++;
    continue;
  }

  // 空行
  if (!line.trim()) {
    closeList(listStack);
    i++;
    continue;
  }

  // 表格
  if (/^\s*\|/.test(line) && i + 1 < src.length && /^\s*\|[\s:|-]+\|\s*$/.test(src[i + 1])) {
    closeList(listStack);
    const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    const head = cells(line);
    out.push('<div class="table-wrap"><table>');
    out.push('<thead><tr>' + head.map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>');
    i += 2;
    while (i < src.length && /^\s*\|/.test(src[i])) {
      out.push('<tr>' + cells(src[i]).map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>');
      i++;
    }
    out.push('</tbody></table></div>');
    continue;
  }

  // 分割线
  if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
    closeList(listStack);
    out.push('<hr />');
    i++;
    continue;
  }

  // 标题
  const h = line.match(/^(#{1,6})\s+(.*)$/);
  if (h) {
    closeList(listStack);
    const level = h[1].length;
    const id = slug(h[2], ++hCount);
    out.push(`<h${level} id="${id}">${inline(h[2])}</h${level}>`);
    if (level === 2 || level === 3) toc.push({ level, id, text: h[2].replace(/[*`]/g, '') });
    i++;
    continue;
  }

  // 引用
  if (/^\s*>/.test(line)) {
    closeList(listStack);
    const buf = [];
    while (i < src.length && /^\s*>/.test(src[i])) {
      buf.push(src[i].replace(/^\s*>\s?/, ''));
      i++;
    }
    out.push(`<blockquote>${inline(buf.join(' '))}</blockquote>`);
    continue;
  }

  // 任务清单
  const task = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/);
  if (task) {
    if (listStack[listStack.length - 1] !== 'ul') { closeList(listStack); listStack.push('ul'); out.push('<ul class="checklist">'); }
    out.push(`<li class="${task[1] === ' ' ? 'todo' : 'done'}">${inline(task[2])}</li>`);
    i++;
    continue;
  }

  // 无序列表
  const ul = line.match(/^(\s*)[-*]\s+(.*)$/);
  if (ul) {
    if (listStack[listStack.length - 1] !== 'ul') { closeList(listStack); listStack.push('ul'); out.push('<ul>'); }
    out.push(`<li>${inline(ul[2])}</li>`);
    i++;
    continue;
  }

  // 有序列表
  const ol = line.match(/^(\s*)\d+\.\s+(.*)$/);
  if (ol) {
    if (listStack[listStack.length - 1] !== 'ol') { closeList(listStack); listStack.push('ol'); out.push('<ol>'); }
    out.push(`<li>${inline(ol[2])}</li>`);
    i++;
    continue;
  }

  // 段落
  closeList(listStack);
  out.push(`<p>${inline(line)}</p>`);
  i++;
}
closeList(listStack);

const tocHtml = toc
  .map((t) => `<a class="lvl-${t.level}" href="#${t.id}">${esc(t.text)}</a>`)
  .join('\n        ');

const html = `<!DOCTYPE html>
<html lang="zh-CN" data-theme="light">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(docTitle)}</title>
<script>
/* 首帧防闪：样式表之前同步写入主题 */
(function () {
  try {
    var s = localStorage.getItem('doc-theme') || 'system';
    var dark = s === 'dark' || (s === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  } catch (e) {}
})();
</script>
<style>
/* ── Tier 1 原始令牌 ── */
:root {
  --p-green-100:#e3efe6; --p-green-500:#4f8f63; --p-green-700:#2f5c40;
  --p-green-200:#cfe3d6; --p-green-800:#7fbf98; --p-green-900:#9ad2b0;
  --p-gray-0:#ffffff; --p-gray-50:#f8f9fa; --p-gray-100:#f1f3f4; --p-gray-200:#e6e8ea;
  --p-gray-400:#9aa0a6; --p-gray-600:#5f6368; --p-gray-800:#202124; --p-gray-900:#141517;
  --p-red-500:#d1363b; --p-amber-500:#c47f10; --p-blue-500:#2f6fd0;
  --p-dark-bg:#121413; --p-dark-surface:#1b1e1c; --p-dark-sidebar:#171a18;
  --p-dark-border:#2b302d; --p-dark-text:#e8ebe9; --p-dark-text-2:#a8aeaa; --p-dark-text-3:#767d78;
  --space-2:8px; --space-3:12px; --space-4:16px; --space-5:20px; --space-6:24px; --space-8:32px;
  --radius-sm:6px; --radius-md:10px; --radius-lg:16px; --radius-full:999px;
  --text-xs:12px; --text-sm:13px; --text-base:14px; --text-lg:16px; --text-xl:20px; --text-2xl:24px; --text-3xl:32px;
  --dur:200ms; --ease:cubic-bezier(.2,.8,.2,1);
}
/* ── Tier 2 语义令牌：浅色 ── */
:root, [data-theme="light"] {
  --color-bg:#f7f8f7; --color-bg-elevated:#ffffff; --color-sidebar:#f2f5f2;
  --color-sidebar-active:#e3efe6; --color-surface:#ffffff; --color-surface-hover:#f8f9fa;
  --color-text-primary:#202124; --color-text-secondary:#5f6368; --color-text-tertiary:#9aa0a6;
  --color-text-inverse:#ffffff; --color-border:#e6e8ea; --color-border-strong:#d5d8db;
  --color-primary:#3f7853; --color-primary-soft:#e3efe6; --color-code-bg:#f1f3f4;
  --color-success:#2f9e5f; --color-warning:#c47f10; --color-danger:#d1363b; --color-info:#2f6fd0;
  --shadow-card:0 1px 2px rgba(16,24,40,.06), 0 1px 3px rgba(16,24,40,.04);
  --shadow-pop:0 8px 24px rgba(16,24,40,.12);
  --tint-head:#f2f7f3;
}
/* ── Tier 2 语义令牌：深色 ── */
[data-theme="dark"] {
  --color-bg:var(--p-dark-bg); --color-bg-elevated:var(--p-dark-surface); --color-sidebar:var(--p-dark-sidebar);
  --color-sidebar-active:#243029; --color-surface:var(--p-dark-surface); --color-surface-hover:#222623;
  --color-text-primary:var(--p-dark-text); --color-text-secondary:var(--p-dark-text-2); --color-text-tertiary:var(--p-dark-text-3);
  --color-text-inverse:#121413; --color-border:var(--p-dark-border); --color-border-strong:#3a403c;
  --color-primary:var(--p-green-800); --color-primary-soft:#1f2a23; --color-code-bg:#222623;
  --color-success:#5fc98a; --color-warning:#e0a94a; --color-danger:#f2767a; --color-info:#7aa9ee;
  --shadow-card:0 1px 2px rgba(0,0,0,.4); --shadow-pop:0 8px 24px rgba(0,0,0,.6);
  --tint-head:#1f2a23;
}
* { box-sizing: border-box; }
html, body { margin:0; padding:0; }
body {
  background: var(--color-bg); color: var(--color-text-primary);
  font: var(--text-base)/1.75 -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif;
  transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
}
a { color: var(--color-primary); text-decoration: none; }
a:hover { text-decoration: underline; }
/* 顶栏 */
.topbar {
  position: sticky; top:0; z-index:20; height:48px; display:flex; align-items:center; gap:var(--space-3);
  padding:0 var(--space-5); background: color-mix(in srgb, var(--color-bg-elevated) 88%, transparent);
  backdrop-filter: blur(8px); border-bottom:1px solid var(--color-border);
}
.brand { display:flex; align-items:center; gap:var(--space-2); font-weight:600; font-size:var(--text-sm); }
.dot { width:20px; height:20px; border-radius:var(--radius-full); background:var(--color-primary); color:var(--color-text-inverse);
  display:grid; place-items:center; font-size:11px; font-weight:700; }
.spacer { flex:1; }
.theme-switch { display:flex; gap:2px; padding:2px; background:var(--color-surface); border:1px solid var(--color-border); border-radius:var(--radius-full); }
.theme-switch button {
  border:0; background:transparent; color:var(--color-text-secondary); cursor:pointer;
  padding:4px 10px; border-radius:var(--radius-full); font-size:var(--text-xs); transition:all var(--dur) var(--ease);
}
.theme-switch button[data-active="true"] { background:var(--color-primary-soft); color:var(--color-primary); font-weight:600; }
.layout { display:grid; grid-template-columns:264px minmax(0,1fr); gap:var(--space-6); max-width:1440px; margin:0 auto; padding:var(--space-6) var(--space-5) 80px; }
nav.toc {
  position:sticky; top:64px; align-self:start; max-height:calc(100vh - 96px); overflow:auto;
  background:var(--color-sidebar); border:1px solid var(--color-border); border-radius:var(--radius-lg); padding:var(--space-4);
  box-shadow: var(--shadow-card);
}
nav.toc .title { font-size:var(--text-xs); text-transform:uppercase; letter-spacing:.08em; color:var(--color-text-tertiary); margin-bottom:var(--space-3); }
nav.toc a { display:block; padding:6px 10px; border-radius:var(--radius-sm); color:var(--color-text-secondary); font-size:var(--text-sm); line-height:1.4; }
nav.toc a:hover { background:var(--color-surface-hover); color:var(--color-text-primary); text-decoration:none; }
nav.toc a.lvl-2 { font-weight:600; color:var(--color-text-primary); margin-top:var(--space-2); }
nav.toc a.lvl-3 { padding-left:22px; }
main { min-width:0; }
main h1 { font-size:var(--text-3xl); line-height:1.3; margin:0 0 var(--space-5); font-weight:700; }
main h2 { font-size:var(--text-2xl); margin:var(--space-8) 0 var(--space-4); padding-bottom:var(--space-3);
  border-bottom:1px solid var(--color-border); font-weight:700; }
main h3 { font-size:var(--text-xl); margin:var(--space-6) 0 var(--space-3); font-weight:600; }
main h4 { font-size:var(--text-lg); margin:var(--space-5) 0 var(--space-2); font-weight:600; color:var(--color-text-secondary); }
p { margin: 0 0 var(--space-4); }
ul, ol { margin:0 0 var(--space-4); padding-left:1.5em; }
li { margin:0 0 6px; }
blockquote { margin:0 0 var(--space-4); padding:var(--space-3) var(--space-4); border-left:3px solid var(--color-primary);
  background:var(--color-primary-soft); border-radius:0 var(--radius-md) var(--radius-md) 0; color:var(--color-text-primary); }
blockquote p { margin:0; }
hr { border:0; border-top:1px solid var(--color-border); margin:var(--space-8) 0; }
code { background:var(--color-code-bg); border:1px solid var(--color-border); border-radius:var(--radius-sm);
  padding:1px 5px; font-size:.9em; font-family:ui-monospace, Consolas, "Cascadia Code", monospace; }
pre.code { background:var(--color-code-bg); border:1px solid var(--color-border); border-radius:var(--radius-md);
  padding:var(--space-4); overflow:auto; position:relative; box-shadow:var(--shadow-card); margin:0 0 var(--space-4); }
pre.code code { background:none; border:0; padding:0; font-size:var(--text-sm); line-height:1.6; color:var(--color-text-primary); }
pre.code::after { content:attr(data-lang); position:absolute; top:8px; right:12px; font-size:10px; letter-spacing:.06em;
  color:var(--color-text-tertiary); text-transform:uppercase; }
.table-wrap { overflow-x:auto; margin:0 0 var(--space-4); border:1px solid var(--color-border); border-radius:var(--radius-md); box-shadow:var(--shadow-card); }
table { border-collapse:collapse; width:100%; font-size:var(--text-sm); background:var(--color-surface); }
th { background:var(--tint-head); text-align:left; font-weight:600; padding:10px 12px; border-bottom:1px solid var(--color-border); }
td { padding:10px 12px; border-bottom:1px solid var(--color-border); vertical-align:top; }
tbody tr:last-child td { border-bottom:0; }
tbody tr:hover { background:var(--color-surface-hover); }
ul.checklist { list-style:none; padding-left:0; }
ul.checklist li { padding-left:26px; position:relative; }
ul.checklist li.todo::before { content:"☐"; position:absolute; left:4px; color:var(--color-text-tertiary); }
ul.checklist li.done::before { content:"☑"; position:absolute; left:4px; color:var(--color-success); }
footer { max-width:1440px; margin:0 auto; padding:0 var(--space-5) var(--space-8);
  color:var(--color-text-tertiary); font-size:var(--text-xs); }
@media (max-width: 960px) {
  .layout { grid-template-columns:1fr; }
  nav.toc { position:static; max-height:none; }
}
@media print { .topbar, nav.toc { display:none; } .layout { grid-template-columns:1fr; } }
</style>
</head>
<body>
<header class="topbar">
  <div class="brand"><span class="dot">教</span><span>${esc(docTitle)}</span></div>
  <div class="spacer"></div>
  <div class="theme-switch" id="themeSwitch">
    <button data-mode="light">浅色</button>
    <button data-mode="dark">深色</button>
    <button data-mode="system">跟随系统</button>
  </div>
</header>
<div class="layout">
  <nav class="toc">
    <div class="title">目录</div>
    ${tocHtml}
  </nav>
  <main>
${out.join('\n')}
  </main>
</div>
<footer>本文档由 Markdown 构建为独立 HTML（Design Token 三层令牌 + data-theme 运行时切换，无外部依赖）。</footer>
<script>
(function () {
  var KEY = 'doc-theme';
  var btns = Array.prototype.slice.call(document.querySelectorAll('#themeSwitch button'));
  function apply(mode) {
    var dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    btns.forEach(function (b) { b.setAttribute('data-active', String(b.dataset.mode === mode)); });
    try { localStorage.setItem(KEY, mode); } catch (e) {}
  }
  var saved = 'system';
  try { saved = localStorage.getItem(KEY) || 'system'; } catch (e) {}
  apply(saved);
  btns.forEach(function (b) { b.addEventListener('click', function () { apply(b.dataset.mode); }); });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
    if ((localStorage.getItem(KEY) || 'system') === 'system') apply('system');
  });
})();
</script>
</body>
</html>
`;

mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, html, 'utf8');
console.log('OK ->', output, '(' + html.length + ' chars)');