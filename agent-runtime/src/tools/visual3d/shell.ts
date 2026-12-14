/** HTML 外壳与样式：只负责版式，场景逻辑在 scene.ts，两边分开便于各自维护 */
export function escHtml(text: string): string {
  return String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const STYLE = [
  ':root{--bg:#0b1220;--panel:#111c2f;--line:#22344f;--fg:#e8f0fb;--muted:#9db0c8;--accent:#4ea1ff;--ok:#31c48d}',
  '*{box-sizing:border-box}html,body{margin:0;height:100%;font:14px/1.6 "Microsoft YaHei",system-ui,sans-serif;background:var(--bg);color:var(--fg)}',
  '#app{display:flex;flex-direction:column;height:100%}',
  'header{display:flex;align-items:center;gap:12px;padding:10px 16px;border-bottom:1px solid var(--line);background:linear-gradient(90deg,#0e1a2c,#0b1220)}',
  'header h1{font-size:16px;margin:0;font-weight:600}header .sub{color:var(--muted);font-size:12px}header .spacer{flex:1}',
  'button{background:var(--panel);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:6px 12px;cursor:pointer;font-size:13px}',
  'button:hover{border-color:var(--accent)}button.on{background:#15365c;border-color:var(--accent)}',
  'main{flex:1;display:flex;min-height:0}',
  '#stage{position:relative;flex:1;min-width:0}#c{width:100%;height:100%;display:block}',
  '#labels{position:absolute;inset:0;pointer-events:none}',
  '.hot{position:absolute;transform:translate(-50%,-50%);pointer-events:auto;cursor:pointer;background:rgba(20,40,70,.86);border:1px solid var(--accent);color:#dbeaff;border-radius:20px;padding:2px 10px;font-size:12px;white-space:nowrap}',
  '.hot:hover{background:var(--accent);color:#04101f}.hot.sel{background:var(--accent);color:#04101f;font-weight:600}',
  'aside{width:330px;border-left:1px solid var(--line);background:var(--panel);display:flex;flex-direction:column;min-height:0}',
  'aside .chapters{padding:10px;border-bottom:1px solid var(--line);max-height:42%;overflow:auto}',
  '.chap{padding:6px 8px;border-radius:8px;cursor:pointer;color:var(--muted)}.chap.on{background:#16304f;color:var(--fg)}.chap b{color:var(--fg)}',
  'aside .point{padding:12px;flex:1;overflow:auto}aside .point h3{margin:0 0 6px;font-size:14px;color:var(--accent)}aside .point p{color:var(--muted);margin:0 0 8px}',
  'aside .foot{padding:10px;border-top:1px solid var(--line);display:flex;gap:8px}',
  '#fallback{position:absolute;inset:0;overflow:auto;padding:24px;background:var(--bg);display:none}',
  '#fallback h2{color:var(--accent);font-size:16px}#fallback li{color:var(--muted);margin:4px 0}',
  '.tip{color:var(--muted);font-size:12px;padding:4px 12px}',
].join('');

export interface ShellOptions {
  title: string;
  subtitle: string;
  specJson: string;
  sceneScript: string;
}

/** 单文件课件外壳：内置 importmap，three.js 走 CDN；脚本失败时由 scene 脚本自己降级 */
export function renderShell(options: ShellOptions): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escHtml(options.title)}</title>
<style>${STYLE}</style>
<script type="importmap">{"imports":{"three":"https://unpkg.com/three@0.160.0/build/three.module.js","three/addons/":"https://unpkg.com/three@0.160.0/examples/jsm/"}}</script>
</head>
<body>
<div id="app">
  <header>
    <h1>${escHtml(options.title)}</h1>
    <span class="sub">${escHtml(options.subtitle)}</span>
    <span class="spacer"></span>
    <button id="btn-rotate" class="on">自动旋转</button>
    <button id="btn-wire">线框模式</button>
    <button id="btn-reset">复位视角</button>
  </header>
  <main>
    <section id="stage">
      <canvas id="c"></canvas>
      <div id="labels"></div>
      <div id="fallback"><h2>三维场景未加载（离线或 CDN 不可达），已切换为文字讲解</h2><ul id="fallback-list"></ul></div>
      <div class="tip">提示：左键拖动旋转 / 右键拖动平移 / 滚轮缩放；点热点或右侧章节查看要点。</div>
    </section>
    <aside>
      <div class="chapters" id="chapters"></div>
      <div class="point" id="point"><h3>开始</h3><p>点击三维热点或右侧章节，查看该知识点的说明。</p></div>
      <div class="foot"><button id="btn-quiz">生成 1 道自测题</button></div>
    </aside>
  </main>
</div>
<script type="application/json" id="scene-data">${options.specJson}</script>
<script type="module">
${options.sceneScript}
</script>
</body>
</html>`;
}