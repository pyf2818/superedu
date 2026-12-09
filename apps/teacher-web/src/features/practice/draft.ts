/** 出题草稿模型与本地预检：预检只拦「结构上一定不合规」的输入，最终判定仍以服务端校验为准 */
import type { QuestionDifficulty, QuestionType } from '@superedu/sdk';

export interface OptionDraft { id: string; text: string; reason: string }

export interface QuestionDraft {
  type: QuestionType;
  difficulty: QuestionDifficulty;
  stem: string;
  options: OptionDraft[];
  answer: string[];
  explanation: string;
  knowledgePoint: string;
}

export function emptyQuestion(): QuestionDraft {
  return {
    type: 'single',
    difficulty: 'basic',
    stem: '',
    options: [
      { id: 'A', text: '', reason: '' },
      { id: 'B', text: '', reason: '' },
      { id: 'C', text: '', reason: '' },
      { id: 'D', text: '', reason: '' },
    ],
    answer: [],
    explanation: '',
    knowledgePoint: '',
  };
}

/** 返回问题清单；空数组表示可提交 */
export function precheck(drafts: QuestionDraft[], meta: { course: string; title: string }): string[] {
  const issues: string[] = [];
  if (meta.course.trim().length < 2) issues.push('课程名至少 2 个字');
  if (meta.title.trim().length < 2) issues.push('题目集标题至少 2 个字');
  if (drafts.length < 3) issues.push('一个题目集至少 3 道题（当前 ' + drafts.length + ' 道）');
  drafts.forEach((q, i) => {
    const no = '第 ' + (i + 1) + ' 题';
    if (q.stem.trim().length < 5) issues.push(no + '题干太短');
    if (q.options.length < 2) issues.push(no + '至少 2 个选项');
    if (q.options.some((o) => !o.text.trim())) issues.push(no + '有选项没填文字');
    if (new Set(q.options.map((o) => o.id.trim().toUpperCase())).size !== q.options.length) issues.push(no + '选项编号重复');
    if (!q.answer.length) issues.push(no + '未设置答案');
    if (q.type === 'single' && q.answer.length !== 1) issues.push(no + '是单选题，只能有 1 个答案');
    if (!q.explanation.trim()) issues.push(no + '缺解析（没有解析的题练习价值很低）');
    if (!q.knowledgePoint.trim()) issues.push(no + '缺知识点标注');
  });
  return issues;
}

/** 转成接口入参：去掉空 reason，避免把空串写进题库 */
export function toPayload(drafts: QuestionDraft[]): {
  type: QuestionType; stem: string; options: { id: string; text: string; reason?: string }[];
  answer: string[]; explanation: string; knowledgePoint: string; difficulty: QuestionDifficulty;
}[] {
  return drafts.map((q) => ({
    type: q.type,
    stem: q.stem.trim(),
    options: q.options.map((o) => {
      const id = o.id.trim().toUpperCase();
      const text = o.text.trim();
      const reason = o.reason.trim();
      return reason ? { id, text, reason } : { id, text };
    }),
    answer: q.answer.map((a) => a.trim().toUpperCase()),
    explanation: q.explanation.trim(),
    knowledgePoint: q.knowledgePoint.trim(),
    difficulty: q.difficulty,
  }));
}