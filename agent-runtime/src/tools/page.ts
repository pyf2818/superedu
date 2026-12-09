/** 网页课件工具：产出单文件 HTML（可离线打开、可翻页、含交互动画），并通过验证门 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolSpec } from './types.ts';
import { num, str } from './types.ts';
import { renderCourseware } from './page-template.ts';

export const pageTools: ToolSpec[] = [
  {
    name: 'page.build',
    description: '生成单文件可交互 HTML 课件/演示网页（含分页、键盘翻页、进度条与动画）',
    parameters: {
      title: { type: 'string', description: '课件标题', required: true },
      content: { type: 'string', description: 'Markdown 正文，按二级标题自动分页' },
      pages: { type: 'number', description: '期望页数（默认 6）' },
      theme: { type: 'string', description: 'light | dark | auto' },
    },
    producesArtifact: true,
    async handler(args, ctx) {
      const title = str(args, 'title', '课堂课件');
      const content = str(args, 'content');
      const pages = num(args, 'pages', 6);
      const theme = str(args, 'theme', 'auto');
      const html = renderCourseware({ title, content, pages, theme, evidence: ctx.lastCitations ?? [] });
      const fileName = 'courseware-' + Date.now().toString(36) + '.html';
      const abs = join(ctx.workspace.artifacts, fileName);
      writeFileSync(abs, html, 'utf8');
      return {
        ok: true,
        digest: '已生成课件 ' + fileName + '（' + Math.round(html.length / 1024) + ' KB）',
        data: { path: abs, fileName },
        artifact: { id: 'a-' + fileName, fileName, type: 'courseware', title, version: 1, status: 'ready' },
      };
    },
  },
];
