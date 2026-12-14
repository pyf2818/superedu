/** 3D 互动课件生成：Markdown 讲稿 → 单文件三维网页（热点/章节/自测/离线兜底） */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolSpec } from './types.ts';
import { str } from './types.ts';
import { chaptersFromMarkdown, defaultChapters, presetOf, type VisualSpec } from './visual3d/spec.ts';
import { renderShell } from './visual3d/shell.ts';
import { SCENE_SCRIPT } from './visual3d/scene.ts';

export { chaptersFromMarkdown, defaultChapters, presetOf, type VisualSpec } from './visual3d/spec.ts';

function specJson(spec: VisualSpec): string {
  return JSON.stringify(spec).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, '');
}

/** 纯函数：同一份 spec 永远生成同样的页面，便于测试与复现 */
export function renderVisual3D(spec: VisualSpec): string {
  return renderShell({
    title: spec.title,
    subtitle: spec.subtitle ?? '三维互动讲解 · 拖动旋转 / 滚轮缩放 / 点热点看要点',
    specJson: specJson(spec),
    sceneScript: SCENE_SCRIPT,
  });
}

export const visualTools: ToolSpec[] = [
  {
    name: 'visual.build',
    description: '生成交互式可视化动画/3D 课件网页（优先传入完整 html 源码实现 Canvas/SVG/Three.js 学科仿真；也可传 preset+content）',
    producesArtifact: true,
    parameters: {
      title: { type: 'string', description: '可视化标题', required: true },
      html: { type: 'string', description: '大模型原生编写的完整单文件交互动画 HTML5 源码（推荐）' },
      content: { type: 'string', description: 'Markdown 讲稿：## 为章节，- 为要点（未传 html 时使用）' },
      preset: { type: 'string', description: 'geometry | molecule | solar | flow，默认 geometry' },
    },
    async handler(args, ctx) {
      const title = str(args, 'title', '三维互动课件');
      const rawHtml = str(args, 'html').trim();
      const content = str(args, 'content');
      const preset = presetOf(str(args, 'preset', 'geometry'));
      const chapters = content.trim() ? chaptersFromMarkdown(content, title) : defaultChapters(title);
      const spec: VisualSpec = { title, preset, chapters };
      let html = rawHtml || renderVisual3D(spec);
      if (!/window\.__supereduErrors/.test(html)) {
        const hookScript = '<script>window.__supereduErrors=[];window.addEventListener("error",e=>window.__supereduErrors.push(e.message));</script>';
        html = html.includes('</head>') ? html.replace('</head>', hookScript + '</head>') : hookScript + html;
      }
      const fileName = 'visual-' + Date.now().toString(36) + '.html';
      mkdirSync(ctx.workspace.artifacts, { recursive: true });
      const abs = join(ctx.workspace.artifacts, fileName);
      writeFileSync(abs, html, 'utf8');
      const points = chapters.reduce((sum, chapter) => sum + chapter.points.length, 0);
      return {
        ok: true,
        digest: rawHtml
          ? '已生成定制交互动画 ' + fileName + '（' + Math.round(html.length / 1024) + ' KB，大模型原生编写）'
          : '已生成 3D 课件 ' + fileName + '（' + chapters.length + ' 章 / ' + points + ' 个热点 / ' + Math.round(html.length / 1024) + ' KB）',
        data: { path: abs, fileName, preset, chapters: chapters.length, points, source: rawHtml ? 'llm-html' : 'preset-3d' },
        artifact: { id: 'a-' + fileName, fileName, type: 'animation', title, version: 1, status: 'ready' },
      };
    },
  },
];