/** 可视化讲解工具：把讲解脚本渲染成带动画、可自检的单文件网页产物 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Citation } from '../../../packages/sdk/src/index.ts';
import type { ToolSpec } from './types.ts';
import { str } from './types.ts';
import { renderExplainer } from './explain-template.ts';
import { evidenceOf } from '../core/evidence.ts';

/** 取本任务最近生成的一篇 Markdown 产物作为讲解正文：动画必须长在真实内容上，而不是模板空壳 */
function latestMarkdown(dir: string): string {
  try {
    const files = readdirSync(dir).filter((f) => f.endsWith('.md'));
    if (!files.length) return '';
    const newest = files
      .map((f) => ({ f, time: statSync(join(dir, f)).mtimeMs }))
      .sort((a, b) => b.time - a.time)[0];
    if (!newest) return '';
    return readFileSync(join(dir, newest.f), 'utf8').replace(/^---[\s\S]*?---\n/, '');
  } catch {
    return '';
  }
}

/** 从正文里提取自测问题与提示，避免为了一个字段多调一次模型 */
function pickQuestion(content: string): { question: string; answer: string } {
  const lines = content.split('\n').map((l) => l.trim()).filter(Boolean);
  const question = lines.find((l) => l.includes('？') || l.includes('?'));
  const answer = lines.find((l) => l.startsWith('- ') && l.length > 20);
  return { question: question ?? '', answer: answer ? answer.replace(/^[-*]\s*/, '') : '' };
}

export const explainTools: ToolSpec[] = [
  {
    name: 'explain.build',
    description: '把讲解内容渲染成「分步动画 + 进度条 + 自测问题 + 引用来源」的单文件 HTML，适合学生端可视化讲解',
    producesArtifact: true,
    parameters: {
      title: { type: 'string', description: '讲解标题', required: true },
      topic: { type: 'string', description: '讲解主题（学生原问题也可）' },
      content: { type: 'string', description: '讲解正文（## 小节会变成分步卡片）' },
      theme: { type: 'string', description: 'light | dark | auto，默认 auto' },
    },
    async handler(args, ctx) {
      const title = str(args, 'title', '可视化讲解');
      const topic = str(args, 'topic', title);
      const content = str(args, 'content') || latestMarkdown(ctx.workspace.artifacts) || topic;
      const evidence: Citation[] = evidenceOf(ctx);
      const picked = pickQuestion(content);
      const html = renderExplainer({
        title,
        topic,
        content,
        question: picked.question,
        answer: picked.answer,
        evidence,
        theme: str(args, 'theme', 'auto'),
      });
      const stamp = Date.now().toString(36);
      const outDir = ctx.workspace.artifacts;
      // 产物必须落在 artifacts 根目录：产物中心与预览接口都只按文件名查找（不做子目录递归）
      const fileName = 'explain-' + stamp + '.html';
      const abs = join(outDir, fileName);
      writeFileSync(abs, html, 'utf8');
      return {
        ok: true,
        digest: '已生成讲解动画 ' + fileName + '（' + Math.round(html.length / 1024) + ' KB）',
        artifact: {
          id: 'a-explain-' + stamp,
          fileName,
          type: 'animation',
          title,
          version: 1,
          status: 'ready',
        },
        data: { path: abs, fileName },
        citations: evidence,
      };
    },
  },
];
