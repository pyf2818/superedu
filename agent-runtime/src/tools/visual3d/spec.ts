/** 3D 课件数据模型 + 从 Markdown 讲稿推导章节与热点（推导规则固定，不猜模型意图） */

export interface VisualPoint {
  label: string;
  text: string;
}

export interface VisualChapter {
  title: string;
  points: VisualPoint[];
}

export type VisualPreset = 'geometry' | 'molecule' | 'solar' | 'flow';

export interface VisualSpec {
  title: string;
  subtitle?: string;
  preset: VisualPreset;
  chapters: VisualChapter[];
}

const PRESETS: VisualPreset[] = ['geometry', 'molecule', 'solar', 'flow'];

export function presetOf(value: string): VisualPreset {
  return (PRESETS as string[]).includes(value) ? (value as VisualPreset) : 'geometry';
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}

/** 标题取「## / ###」；要点取「- / * / 数字.」；没有标题时按段落切，保证总有可讲内容 */
export function chaptersFromMarkdown(markdown: string, fallbackTitle: string): VisualChapter[] {
  const lines = String(markdown ?? '').split(/\r?\n/);
  const chapters: VisualChapter[] = [];
  let current: VisualChapter | undefined;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const heading = line.match(/^#{2,4}\s+(.*)$/);
    if (heading) {
      current = { title: clip(heading[1] ?? '', 40), points: [] };
      chapters.push(current);
      continue;
    }
    const bullet = line.match(/^(?:[-*+]|\d+[.、)])\s+(.*)$/);
    if (bullet) {
      if (!current) {
        current = { title: fallbackTitle, points: [] };
        chapters.push(current);
      }
      const text = bullet[1] ?? '';
      const [head, ...rest] = text.split(/[：:]/);
      current.points.push({ label: clip(head ?? text, 12), text: clip(rest.join('：') || text, 160) });
      continue;
    }
    if (line.startsWith('#')) continue;
    if (!current) {
      current = { title: fallbackTitle, points: [] };
      chapters.push(current);
    }
    current.points.push({ label: clip(line, 12), text: clip(line, 160) });
  }
  return chapters
    .map((chapter) => ({ title: chapter.title || fallbackTitle, points: chapter.points.slice(0, 6) }))
    .filter((chapter) => chapter.points.length > 0)
    .slice(0, 6);
}

/** 没有讲稿时的最小可用结构：至少给一页可讲的框架，不生成空白课件 */
export function defaultChapters(topic: string): VisualChapter[] {
  return [
    { title: '场景导入', points: [{ label: '真实场景', text: '用一个与「' + topic + '」相关的真实岗位场景开场，提出本节要解决的问题。' }] },
    { title: '核心概念', points: [{ label: '概念与边界', text: '给出「' + topic + '」的定义、适用范围与常见误区。' }] },
    { title: '动手演示', points: [{ label: '分步操作', text: '按 3–5 步演示关键操作，每步说明判断依据。' }] },
    { title: '检验与小结', points: [{ label: '课堂自测', text: '用 1 道判断题 + 1 个改错任务检验掌握情况。' }] },
  ];
}