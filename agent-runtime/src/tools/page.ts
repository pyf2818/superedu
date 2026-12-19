/** 网页课件工具：产出单文件 HTML（可离线打开、可翻页、含交互动画），并通过验证门 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolSpec } from './types.ts';
import { num, str } from './types.ts';
import { renderCourseware } from './page-template.ts';
import { evidenceOf } from '../core/evidence.ts';

const MAX_FALLBACK_BYTES = 200 * 1024;

/** 工作区里最近修改的一份 Markdown（教案/纪要），用于正文缺失时的兜底 */
function latestMarkdown(dir: string): { name: string; content: string } | null {
  try {
    const files = readdirSync(dir)
      .filter((name) => name.toLowerCase().endsWith('.md'))
      .map((name) => ({ name, mtime: statSync(join(dir, name)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    const top = files[0];
    if (!top) return null;
    const raw = readFileSync(join(dir, top.name), 'utf8');
    return { name: top.name, content: raw.slice(0, MAX_FALLBACK_BYTES) };
  } catch {
    return null;
  }
}

export const pageTools: ToolSpec[] = [
  {
    name: 'page.build',
    description: '生成单文件可交互 HTML 课件/演示网页（优先传入完整 html 源码；也可传 Markdown content 自动分页渲染）',
    parameters: {
      title: { type: 'string', description: '课件标题', required: true },
      html: { type: 'string', description: '大模型原生编写的完整单文件 HTML5 源码（推荐：可含 CSS/JS/SVG/Canvas 交互）' },
      content: { type: 'string', description: 'Markdown 正文，按二级标题自动分页（未传 html 时使用）' },
      pages: { type: 'number', description: '期望页数（默认 6）' },
      theme: { type: 'string', description: 'light | dark | auto' },
    },
    producesArtifact: true,
    async handler(args, ctx) {
      const title = str(args, 'title', '课堂课件');
      const rawHtml = str(args, 'html').trim();
      let content = str(args, 'content');
      let fromFallback = false;
      if (!rawHtml && !content.trim()) {
        const fallback = latestMarkdown(ctx.workspace.artifacts);
        if (fallback) {
          content = fallback.content;
          fromFallback = true;
        }
      }
      const pages = num(args, 'pages', 6);
      const theme = str(args, 'theme', 'auto');
      let html = rawHtml || renderCourseware({ title, content, pages, theme, evidence: evidenceOf(ctx) });
      if (!/window\.__supereduErrors/.test(html)) {
        const hookScript = '<script>window.__supereduErrors=[];window.addEventListener("error",e=>window.__supereduErrors.push(e.message));</script>';
        html = html.includes('</head>') ? html.replace('</head>', hookScript + '</head>') : hookScript + html;
      }
      const fileName = 'courseware-' + Date.now().toString(36) + '.html';
      const abs = join(ctx.workspace.artifacts, fileName);
      writeFileSync(abs, html, 'utf8');
      return {
        ok: true,
        digest: '已生成课件 ' + fileName + '（' + Math.round(html.length / 1024) + ' KB）'
          + (rawHtml ? '；大模型原生 HTML5' : fromFallback ? '；正文取自工作区最近一份教案' : ''),
        data: { path: abs, fileName, contentSource: rawHtml ? 'llm-html' : fromFallback ? 'latest-lesson-plan' : 'model' },
        artifact: { id: 'a-' + fileName, fileName, type: 'courseware', title, version: 1, status: 'ready' },
      };
    },
  },
];
