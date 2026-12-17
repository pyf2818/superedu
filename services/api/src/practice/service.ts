/**
 * 练习服务：取题（不含答案）→ 服务端判定 → 错题记账 → 报告聚合。
 * 判分永远在服务端做：前端只负责提交选项；错因来自题目的干扰项标注，没标注就如实不写。
 * 题目集的增删在 authoring.ts（教师侧），避免本文件承担两种职责而膨胀。
 */
import type {
  AttemptAnswerInput, AttemptResult, AttemptResultItem, PracticeQuestionView,
  PracticeSetSummary, QuestionDifficulty, StudyReport, WrongItem,
} from '../../../../packages/sdk/src/index.ts';
import type { TutorActivity } from '../study/activity.ts';
import { buildStudentReport } from './report.ts';
import type { PracticeAttempt, PracticeQuestion, PracticeSet, PracticeStore, WrongRecord } from './store.ts';

export interface PracticeService {
  sets(ownerId: string): PracticeSetSummary[];
  detail(setId: string, studentId: string): { set: PracticeSetSummary; questions: PracticeQuestionView[] } | undefined;
  grade(input: {
    setId: string;
    studentId: string;
    answers: AttemptAnswerInput[];
    elapsedMs: number;
    /** 只对题目子集计分（变式训练用）；不传表示整卷 */
    questionIds?: string[];
  }):
    | { ok: true; result: AttemptResult }
    | { ok: false; error: string; message: string };
  wrongs(studentId: string, includeResolved: boolean): WrongItem[];
  /** 记一条非题库错题（助学 Agent 自测里做错的题）：题干与解析随记录存，不依赖题库 */
  addCustomWrong(studentId: string, input: { stem: string; knowledgePoint?: string; answer?: string[]; explanation?: string }): WrongItem;
  resolve(questionId: string, studentId: string, resolved: boolean): boolean;
  /** 变式训练：同题目集、同知识点的其它题目（来自题库，不是现编题） */
  variants(questionId: string): {
    questionId: string;
    knowledgePoint: string;
    setId: string;
    setTitle: string;
    questions: PracticeQuestionView[];
    note: string;
  } | undefined;
  report(studentId: string, tutor: TutorActivity): StudyReport;
  stats(): { sets: number; questions: number; attempts: number; wrongs: number };
  /** 题库里出现过的知识点（去重）——学习报告里对话关注点的匹配词典 */
  pointIndex(): string[];
}

let seq = 0;
function nextId(prefix: string): string {
  seq += 1;
  return prefix + '-' + Date.now().toString(36) + '-' + seq;
}

/** 选项集合标准化：忽略顺序与大小写，多选答案按集合比较 */
function canonical(ids: readonly string[]): string {
  return [...ids].map((s) => s.trim().toUpperCase()).filter(Boolean).sort().join(',');
}

/** 错因只来自被选中的干扰项标注；没有标注时返回 undefined（不编造） */
function wrongReason(question: PracticeQuestion, chosen: readonly string[]): string | undefined {
  const hits = question.options.filter((o) => chosen.includes(o.id) && o.reason).map((o) => o.reason as string);
  return hits.length ? hits.join('；') : undefined;
}

export function questionsOf(store: PracticeStore, setId: string): PracticeQuestion[] {
  return store.state.questions.filter((q) => q.setId === setId).sort((a, b) => a.order - b.order);
}

/** 服务端题目 → 下发给学生的视图：只保留 id/text，answer 与 explanation 不出网 */
export function toView(q: PracticeQuestion): PracticeQuestionView {
  return {
    id: q.id,
    order: q.order,
    type: q.type,
    stem: q.stem,
    options: q.options.map((o) => ({ id: o.id, text: o.text })),
    knowledgePoint: q.knowledgePoint,
    difficulty: q.difficulty,
  };
}

export function summaryOf(store: PracticeStore, set: PracticeSet, studentId: string): PracticeSetSummary {
  const mine = store.state.attempts.filter((a) => a.setId === set.id && a.studentId === studentId);
  const ids = new Set(questionsOf(store, set.id).map((q) => q.id));
  const openWrong = store.state.wrongs
    .filter((w) => w.studentId === studentId && !w.resolvedAt && ids.has(w.questionId)).length;
  const last = mine.reduce<number | null>((acc, a) => (acc === null || a.createdAt > acc ? a.createdAt : acc), null);
  return {
    id: set.id,
    course: set.course,
    title: set.title,
    source: set.source,
    questionCount: ids.size,
    knowledgePoints: set.knowledgePoints,
    attempted: mine.length,
    bestScore: mine.length ? Math.max(...mine.map((a) => a.score)) : null,
    lastAt: last,
    openWrong,
  };
}

export function createPracticeService(store: PracticeStore): PracticeService {
  return {
    sets: (ownerId) => store.state.sets.map((s) => summaryOf(store, s, ownerId)),

    detail(setId, studentId) {
      const set = store.state.sets.find((s) => s.id === setId);
      if (!set) return undefined;
      const questions: PracticeQuestionView[] = questionsOf(store, setId).map(toView);
      return { set: summaryOf(store, set, studentId), questions };
    },

    grade({ setId, studentId, answers, elapsedMs, questionIds }) {
      const set = store.state.sets.find((s) => s.id === setId);
      if (!set) return { ok: false, error: 'not_found', message: '题目集不存在' };
      const all = questionsOf(store, setId);
      if (!all.length) return { ok: false, error: 'empty_set', message: '该题目集还没有题目' };
      // 只允许针对本题目集的子集计分：别的题目集的 id 一律拒绝，避免「拿简单题刷分」
      const requested = questionIds?.length ? [...new Set(questionIds)] : null;
      if (requested && requested.some((id) => !all.some((q) => q.id === id))) {
        return { ok: false, error: 'bad_scope', message: 'questionIds 必须属于该题目集' };
      }
      const questions = requested ? all.filter((q) => requested.includes(q.id)) : all;
      const submitted = answers.filter((a) => questions.some((q) => q.id === a.questionId));
      if (!submitted.length) return { ok: false, error: 'empty_answers', message: '至少作答一题才能提交' };

      const chosenMap = new Map(submitted.map((a) => [a.questionId, a.choice]));
      const items: AttemptResultItem[] = [];
      const knowledge = new Map<string, { total: number; correct: number }>();
      let correctCount = 0;

      for (const q of questions) {
        const chosen = chosenMap.get(q.id);
        const picked = chosen ?? [];
        const isCorrect = chosen ? canonical(picked) === canonical(q.answer) : false;
        if (isCorrect) correctCount += 1;
        const entry = knowledge.get(q.knowledgePoint) ?? { total: 0, correct: 0 };
        entry.total += 1;
        if (isCorrect) entry.correct += 1;
        knowledge.set(q.knowledgePoint, entry);
        const reason = isCorrect ? undefined : wrongReason(q, picked);
        items.push({
          questionId: q.id,
          stem: q.stem,
          knowledgePoint: q.knowledgePoint,
          correct: isCorrect,
          chosen: picked,
          answer: q.answer,
          explanation: q.explanation,
          ...(reason ? { reason } : {}),
        });
      }

      const total = questions.length;
      const score = Math.round((correctCount / total) * 100);
      const attempt: PracticeAttempt = {
        id: nextId('att'),
        setId,
        studentId,
        score,
        correctCount,
        total,
        elapsedMs: Math.max(0, Math.round(elapsedMs)),
        items: items.map((i) => ({ questionId: i.questionId, chosen: i.chosen, correct: i.correct })),
        createdAt: Date.now(),
      };
      store.state.attempts.push(attempt);

      // 错题记账：答对则关闭旧错题，答错则累加次数并重新打开（不静默丢弃历史）
      for (const item of items) {
        const found = store.state.wrongs.find((w) => w.questionId === item.questionId && w.studentId === studentId);
        if (item.correct) {
          if (found && !found.resolvedAt) found.resolvedAt = attempt.createdAt;
          continue;
        }
        if (found) {
          found.occurrences += 1;
          found.lastAt = attempt.createdAt;
          found.lastChosen = item.chosen;
          found.resolvedAt = undefined;
        } else {
          store.state.wrongs.push({
            questionId: item.questionId,
            studentId,
            occurrences: 1,
            lastAt: attempt.createdAt,
            lastChosen: item.chosen,
          });
        }
      }
      store.save();

      return {
        ok: true,
        result: {
          attemptId: attempt.id,
          setId,
          setTitle: set.title,
          score,
          correctCount,
          total,
          createdAt: attempt.createdAt,
          elapsedMs: attempt.elapsedMs,
          items,
          knowledge: [...knowledge.entries()].map(([point, v]) => ({ point, total: v.total, correct: v.correct })),
        },
      };
    },

    wrongs(studentId, includeResolved) {
      const questionById = new Map(store.state.questions.map((q) => [q.id, q]));
      const setById = new Map(store.state.sets.map((s) => [s.id, s]));
      return store.state.wrongs
        .filter((w) => w.studentId === studentId && (includeResolved || !w.resolvedAt))
        .map((w) => {
          const q = questionById.get(w.questionId);
          const set = q ? setById.get(q.setId) : undefined;
          const reason = q ? wrongReason(q, w.lastChosen) : undefined;
          const custom = q ? undefined : w.custom;
          const item: WrongItem = {
            questionId: w.questionId,
            setId: q?.setId ?? '',
            setTitle: set?.title ?? (custom ? '助学 Agent 自测错题' : '（题目集已删除）'),
            stem: q?.stem ?? custom?.stem ?? '',
            knowledgePoint: q?.knowledgePoint ?? custom?.knowledgePoint ?? '',
            occurrences: w.occurrences,
            lastAt: w.lastAt,
            lastChosen: w.lastChosen,
            answer: q?.answer ?? custom?.answer ?? [],
            explanation: q?.explanation ?? custom?.explanation ?? '',
            resolved: Boolean(w.resolvedAt),
          };
          return reason ? { ...item, reason } : item;
        })
        .sort((a, b) => b.lastAt - a.lastAt);
    },

    resolve(questionId, studentId, resolved) {
      const found = store.state.wrongs.find((w) => w.questionId === questionId && w.studentId === studentId);
      if (!found) return false;
      found.resolvedAt = resolved ? Date.now() : undefined;
      store.save();
      return true;
    },

    addCustomWrong(studentId, input) {
      const stem = String(input.stem ?? '').trim().slice(0, 600);
      if (!stem) throw new Error('需要题干');
      const questionId = 'study-' + nextId('w');
      const custom = {
        stem,
        knowledgePoint: String(input.knowledgePoint ?? '').trim().slice(0, 60),
        answer: (input.answer ?? []).map((a) => String(a)).slice(0, 8),
        explanation: String(input.explanation ?? '').trim().slice(0, 800),
      };
      const record: WrongRecord = {
        questionId, studentId, occurrences: 1, lastAt: Date.now(), lastChosen: [],
        custom,
      };
      store.state.wrongs.push(record);
      store.save();
      return {
        questionId, setId: '', setTitle: '助学 Agent 自测错题', stem,
        knowledgePoint: custom.knowledgePoint, occurrences: 1, lastAt: record.lastAt,
        lastChosen: [], answer: custom.answer, explanation: custom.explanation, resolved: false,
      };
    },

    variants(questionId) {
      const question = store.state.questions.find((q) => q.id === questionId);
      if (!question) return undefined;
      const set = store.state.sets.find((s) => s.id === question.setId);
      const rank: Record<QuestionDifficulty, number> = { basic: 0, medium: 1, hard: 2 };
      const near = (q: PracticeQuestion): number => Math.abs(rank[q.difficulty] - rank[question.difficulty]);
      const others = questionsOf(store, question.setId)
        .filter((q) => q.id !== question.id && q.knowledgePoint === question.knowledgePoint)
        .sort((a, b) => near(a) - near(b) || a.order - b.order);
      const note = others.length
        ? '同类题取自题库中「同题目集 + 同知识点」的其它题目，共 ' + others.length + ' 道，按与当前题的难度接近程度排序；这些题有标准答案与解析，不是模型现编的题。'
        : '本题目集里该知识点只有这 1 道题，暂无同类变式题：可以先重做整卷，或请老师在题库补充该知识点的题。';
      return {
        questionId: question.id,
        knowledgePoint: question.knowledgePoint,
        setId: question.setId,
        setTitle: set?.title ?? '',
        questions: others.map(toView),
        note,
      };
    },

    report: (studentId, tutor) => buildStudentReport({ state: store.state, studentId, tutor }),

    stats: () => ({
      sets: store.state.sets.length,
      questions: store.state.questions.length,
      attempts: store.state.attempts.length,
      wrongs: store.state.wrongs.filter((w) => !w.resolvedAt).length,
    }),

    pointIndex: () => [...new Set(store.state.questions.map((q) => q.knowledgePoint).filter((p) => p && p.trim().length > 0))],
  };
}