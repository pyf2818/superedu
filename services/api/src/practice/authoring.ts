/** 题目集管理（教师侧）：建集校验 + 删除保护。有作答记录的题目集不允许删除，否则报告与错题本会对不上 */
import type { QuestionDifficulty, QuestionType } from '../../../../packages/sdk/src/index.ts';
import type { PracticeOption, PracticeQuestion, PracticeSet, PracticeStore } from './store.ts';

export interface RawQuestionInput {
  type: QuestionType;
  stem: string;
  options: { id: string; text: string; reason?: string }[];
  answer: string[];
  explanation: string;
  knowledgePoint: string;
  difficulty?: QuestionDifficulty;
}

export interface CreateSetInput {
  ownerId: string;
  course: string;
  title: string;
  source?: string;
  questions: RawQuestionInput[];
}

export type CreateSetResult =
  | { ok: true; set: PracticeSet }
  | { ok: false; error: string; message: string };

export type RemoveSetResult = 'ok' | 'not_found' | 'forbidden' | 'has_attempts';

let seq = 0;
function nextId(prefix: string): string {
  seq += 1;
  return prefix + '-' + Date.now().toString(36) + '-' + seq;
}

export interface PracticeAuthoring {
  createSet(input: CreateSetInput): CreateSetResult;
  removeSet(setId: string, ownerId: string): RemoveSetResult;
}

export function createPracticeAuthoring(store: PracticeStore): PracticeAuthoring {
  return {
    createSet(input) {
      const course = input.course.trim();
      const title = input.title.trim();
      if (course.length < 2 || title.length < 2) {
        return { ok: false, error: 'bad_meta', message: '课程名与题目集标题至少 2 个字' };
      }
      if (input.questions.length < 3) {
        return { ok: false, error: 'too_few_questions', message: '一个题目集至少 3 道题' };
      }
      const setId = nextId('ps');
      const questions: PracticeQuestion[] = [];
      for (const [i, raw] of input.questions.entries()) {
        const stem = raw.stem.trim();
        const explanation = raw.explanation.trim();
        const knowledgePoint = raw.knowledgePoint.trim();
        const optionIds = raw.options.map((o) => o.id.trim().toUpperCase());
        const answer = raw.answer.map((a) => a.trim().toUpperCase());
        const no = '第 ' + (i + 1) + ' 题';
        if (stem.length < 5) return { ok: false, error: 'bad_stem', message: no + '题干太短' };
        if (raw.options.length < 2) return { ok: false, error: 'bad_options', message: no + '至少 2 个选项' };
        if (new Set(optionIds).size !== optionIds.length) {
          return { ok: false, error: 'dup_option', message: no + '的选项编号重复' };
        }
        if (!answer.length || answer.some((a) => !optionIds.includes(a))) {
          return { ok: false, error: 'bad_answer', message: no + '的答案必须落在选项内' };
        }
        if (raw.type === 'single' && answer.length !== 1) {
          return { ok: false, error: 'bad_answer', message: no + '是单选题，只能有 1 个答案' };
        }
        if (!explanation || !knowledgePoint) {
          return { ok: false, error: 'bad_explanation', message: no + '需要解析与知识点' };
        }
        const options: PracticeOption[] = raw.options.map((o, oi) => ({
          id: optionIds[oi] ?? 'A',
          text: o.text.trim(),
          ...(o.reason ? { reason: o.reason } : {}),
        }));
        questions.push({
          id: setId + '-q' + (i + 1),
          setId,
          order: i + 1,
          type: raw.type,
          stem,
          options,
          answer,
          explanation,
          knowledgePoint,
          difficulty: raw.difficulty ?? 'basic',
        });
      }
      const set: PracticeSet = {
        id: setId,
        course,
        title,
        ownerId: input.ownerId,
        source: input.source?.trim() || '教师自编题',
        knowledgePoints: [...new Set(questions.map((q) => q.knowledgePoint))],
        createdAt: Date.now(),
      };
      store.state.sets.push(set);
      store.state.questions.push(...questions);
      store.save();
      return { ok: true, set };
    },

    removeSet(setId, ownerId) {
      const set = store.state.sets.find((s) => s.id === setId);
      if (!set) return 'not_found';
      if (set.ownerId !== ownerId) return 'forbidden';
      if (store.state.attempts.some((a) => a.setId === setId)) return 'has_attempts';
      store.state.sets = store.state.sets.filter((s) => s.id !== setId);
      store.state.questions = store.state.questions.filter((q) => q.setId !== setId);
      store.save();
      return 'ok';
    },
  };
}