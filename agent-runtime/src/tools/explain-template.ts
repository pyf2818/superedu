/** 讲解动画渲染：把知识点渲染成「分步 + 动画 + 自检」的单文件网页（无外部依赖，可离线打开） */
import type { Citation } from '../../../packages/sdk/src/index.ts';

export interface ExplainerOptions {
  title: string;
  topic: string;
  content: string;
  question: string;
  answer: string;
  evidence: Citation[];
  theme: string;
}

const esc = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 行内轻标记：**重点** 与 `代码`，避免引入 Markdown 依赖 */
function inline(text: string): string {
  return esc(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
}

interface Step { heading: string; lines: string[] }

function splitSteps(content: string): Step[] {
  const steps: Step[] = [];
  let heading = '核心概念';
  let buffer: string[] = [];
  const push = (): void => {
    const kept = buffer.map((l) => l.trim()).filter(Boolean);
    if (kept.length) steps.push({ heading, lines: kept });
    buffer = [];
  };
  for (const raw of content.split('\n')) {
    const h2 = raw.match(/^##\s+(.*)$/);
    if (h2) { push(); heading = (h2[1] ?? '下一步').trim(); continue; }
    buffer.push(raw);
  }
  push();
  if (!steps.length) steps.push({ heading: '核心概念', lines: ['（暂无内容）'] });
  // 只有一段正文时（离线模型常见）按行拆成多步：动画至少要有 3 个节拍，否则「分步讲解」看不出结构
  if (steps.length < 2 && steps[0]) {
    const kept = steps[0].lines.filter((l) => l.length > 8);
    if (kept.length >= 3) {
      const size = Math.ceil(kept.length / Math.min(4, kept.length));
      const rebuilt: Step[] = [];
      for (let i = 0; i < kept.length; i += size) {
        rebuilt.push({ heading: '第 ' + (rebuilt.length + 1) + ' 步', lines: kept.slice(i, i + size) });
      }
      steps.splice(0, steps.length, ...rebuilt);
    }
  }
  return steps.slice(0, 8);
}

/** 动画舞台：节点按步点亮 + 沿轨道循环流动，纯 CSS/SVG 动画，尊重 prefers-reduced-motion */
function stage(steps: Step[]): string {
  const n = steps.length;
  const gap = n > 1 ? Math.min(150, 620 / (n - 1)) : 0;
  let track = '';
  let nodes = '';
  for (let i = 0; i < n; i += 1) {
    const cx = 60 + i * gap;
    const node = steps[i];
    const label = node ? node.heading.slice(0, 10) : '';
    if (i > 0) track += '<line class="track" x1="' + (cx - gap) + '" y1="70" x2="' + cx + '" y2="70" />';
    nodes += '<g class="node" data-node="' + i + '" transform="translate(' + cx + ',70)">'
      + '<circle r="26" />'
      + '<text y="6">' + (i + 1) + '</text>'
      + '<text class="node__label" y="52">' + esc(label) + '</text>'
      + '</g>';
  }
  return '<svg class="stage" viewBox="0 0 ' + (120 + (n - 1) * gap) + ' 120" role="img" aria-label="讲解进度动画">'
    + '<defs><radialGradient id="glow"><stop offset="0%" stop-color="currentColor" stop-opacity="0.55" />'
    + '<stop offset="100%" stop-color="currentColor" stop-opacity="0" /></radialGradient></defs>'
    + track
    + '<circle class="token" r="7"><animateMotion dur="6s" repeatCount="indefinite" path="M 60 70 L '
    + (60 + (n - 1) * gap) + ' 70" /></circle>'
    + nodes
    + '</svg>';
}

function body(steps: Step[]): string {
  return steps.map((step, i) => {
    return '<section class="step" data-step="' + i + '"' + (i === 0 ? ' data-active="1"' : '') + '>'
      + '<p class="step__idx">步 ' + (i + 1) + ' / ' + steps.length + '</p>'
      + '<h3>' + inline(step.heading) + '</h3>'
      + step.lines.map((line) => '<p>' + inline(line) + '</p>').join('')
      + '</section>';
  }).join('');
}

function refs(evidence: Citation[]): string {
  if (!evidence.length) return '<p class="note">本次讲解未检索到课程资料：先到「我的资料」上传讲义，讲解就能逐条引用原文。</p>';
  return '<ul class="refs">' + evidence.map((c) => {
    return '<li><strong>' + esc(c.docTitle) + '</strong><span>' + esc(c.snippet.slice(0, 80)) + '</span></li>';
  }).join('') + '</ul>';
}

export function renderExplainer(opts: ExplainerOptions): string {
  const steps = splitSteps(opts.content);
  const question = opts.question
    ? '<section class="check"><h3>自测：' + inline(opts.question) + '</h3>'
      + '<button class="btn" type="button" data-reveal>先想 30 秒，再看提示</button>'
      + '<div class="answer" data-answer="0"><p>' + inline(opts.answer || '先自己复述一遍，再对照上面的步骤检查。') + '</p></div></section>'
    : '';
  return [
    '<!DOCTYPE html>',
    '<html lang="zh-CN" data-theme="' + esc(opts.theme) + '">',
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<title>' + esc(opts.title) + '</title>',
    '<style>',
    ':root { --bg:#f6f7f9; --fg:#1f2328; --muted:#5b636e; --line:#e3e6ea; --soft:#eceff3; --card:#fff; --accent:#1f7a5a; }',
    '[data-theme="dark"] { --bg:#14171a; --fg:#e8ebee; --muted:#9aa4b0; --line:#2a3038; --soft:#1d2227; --card:#191d22; --accent:#4cc38a; }',
    '@media (prefers-color-scheme: dark) { :root[data-theme="auto"] { --bg:#14171a; --fg:#e8ebee; --muted:#9aa4b0; --line:#2a3038; --soft:#1d2227; --card:#191d22; --accent:#4cc38a; } }',
    '* { box-sizing:border-box; }',
    'body { margin:0; padding:24px; background:var(--bg); color:var(--fg); font:15px/1.7 "Microsoft YaHei",system-ui,sans-serif; }',
    '.wrap { max-width:820px; margin:0 auto; display:grid; gap:16px; }',
    'header, footer, section { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:16px 18px; }',
    'h1 { font-size:22px; margin:6px 0 4px; }',
    'h3 { font-size:16px; margin:0 0 8px; }',
    '.kicker { margin:0; color:var(--muted); font-size:13px; }',
    '.tools { display:flex; gap:8px; margin-top:12px; }',
    '.bar { height:6px; background:var(--soft); border-radius:99px; overflow:hidden; }',
    '.bar span { display:block; height:100%; width:0; background:var(--accent); transition:width .3s ease; }',
    '.stage { color:var(--accent); width:100%; height:120px; display:block; }',
    '.track { stroke:var(--line); stroke-width:3; }',
    '.node circle { fill:var(--card); stroke:var(--line); stroke-width:3; transition:stroke .3s ease; }',
    '.node text { fill:var(--muted); text-anchor:middle; font-size:14px; }',
    '.node__label { font-size:11px; }',
    '.node[data-on="1"] circle { stroke:var(--accent); }',
    '.node[data-on="1"] text { fill:var(--fg); font-weight:700; }',
    '.token { fill:var(--accent); }',
    '.step { opacity:.45; transition:opacity .3s ease, transform .3s ease; }',
    '.step[data-active="1"] { opacity:1; animation:rise .35s ease; }',
    '.step__idx { margin:0; color:var(--muted); font-size:12px; }',
    '.step p:last-child { margin-bottom:0; }',
    '.ctrls { display:flex; align-items:center; gap:10px; }',
    '.btn { border:1px solid var(--line); background:var(--soft); color:var(--fg); border-radius:8px; padding:7px 12px; cursor:pointer; }',
    '.answer[data-open="0"] { display:none; }',
    'code { background:var(--soft); padding:1px 5px; border-radius:5px; }',
    '.refs { margin:0; padding-left:18px; color:var(--muted); font-size:13px; }',
    '.refs span { display:block; }',
    '.note { margin:0; color:var(--muted); font-size:13px; }',
    '@keyframes rise { from { opacity:.2; transform:translateY(6px); } to { opacity:1; transform:none; } }',
    '@media (prefers-reduced-motion: reduce) { .step { transition:none; animation:none; } .token { display:none; } }',
    '@media print { body { background:#fff; } .ctrls { display:none; } .step { opacity:1; } }',
    '</style>',
    '</head>',
    '<body>',
    '<div class="wrap">',
    '<header>',
    '<p class="kicker">可视化讲解 · 分步动画</p>',
    '<h1>' + esc(opts.title) + '</h1>',
    '<p class="kicker">主题：' + esc(opts.topic) + ' · 共 ' + steps.length + ' 步</p>',
    '<div class="tools">',
    '<button class="btn" type="button" data-theme-toggle>深浅色</button>',
    '<button class="btn" type="button" data-print>打印</button>',
    '</div>',
    '<div class="bar" style="margin-top:12px"><span data-progress></span></div>',
    '</header>',
    stage(steps),
    body(steps),
    question,
    '<footer>',
    '<h3>讲解依据</h3>',
    refs(opts.evidence),
    '</footer>',
    '<footer class="ctrls">',
    '<button class="btn" type="button" data-prev>上一步</button>',
    '<button class="btn" type="button" data-next>下一步</button>',
    '<button class="btn" type="button" data-play>自动播放</button>',
    '<span class="kicker">← → 键或空格也能翻步</span>',
    '</footer>',
    '</div>',
    '<script>',
    '(function () {',
    "var steps = Array.prototype.slice.call(document.querySelectorAll('.step'));",
    "var nodes = Array.prototype.slice.call(document.querySelectorAll('.node'));",
    "var bar = document.querySelector('[data-progress]');",
    'var index = 0;',
    'var timer = null;',
    'function render() {',
    'steps.forEach(function (el, i) {',
    "if (i === index) { el.setAttribute('data-active', '1'); } else { el.removeAttribute('data-active'); }",
    '});',
    'nodes.forEach(function (el, i) {',
    "if (i <= index) { el.setAttribute('data-on', '1'); } else { el.removeAttribute('data-on'); }",
    '});',
    "if (bar) { bar.style.width = (steps.length ? ((index + 1) / steps.length) * 100 : 0) + '%'; }",
    '}',
    'function go(stepIndex) {',
    'index = Math.min(Math.max(index + stepIndex, 0), steps.length - 1);',
    'render();',
    '}',
    "document.querySelector('[data-prev]').addEventListener('click', function () { go(-1); });",
    "document.querySelector('[data-next]').addEventListener('click', function () { go(1); });",
    "var play = document.querySelector('[data-play]');",
    "play.addEventListener('click', function () {",
    'if (timer) { clearInterval(timer); timer = null; play.textContent = "自动播放"; return; }',
    'play.textContent = "暂停";',
    'timer = setInterval(function () {',
    'if (index >= steps.length - 1) { clearInterval(timer); timer = null; play.textContent = "自动播放"; return; }',
    'go(1);',
    '}, 2600);',
    '});',
    "var reveal = document.querySelector('[data-reveal]');",
    'if (reveal) {',
    "reveal.addEventListener('click', function () {",
    "var box = document.querySelector('[data-answer]');",
    "var open = box.getAttribute('data-open') === '1';",
    "box.setAttribute('data-open', open ? '0' : '1');",
    "reveal.textContent = open ? '先想 30 秒，再看提示' : '收起提示';",
    '});',
    '}',
    "document.addEventListener('keydown', function (e) {",
    "if (e.key === 'ArrowRight' || e.key === ' ') { go(1); }",
    "if (e.key === 'ArrowLeft') { go(-1); }",
    '});',
    "document.querySelector('[data-theme-toggle]').addEventListener('click', function () {",
    'var root = document.documentElement;',
    "root.setAttribute('data-theme', root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');",
    '});',
    "document.querySelector('[data-print]').addEventListener('click', function () { window.print(); });",
    'render();',
    '})();',
    '</script>',
    '</body>',
    '</html>',
  ].join('\n');
}
