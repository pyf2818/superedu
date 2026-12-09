/**
 * 练习与错题协议（M7）：题目集 → 作答 → 服务端判定 → 错题本 → 学习报告。
 * 硬约束：答案与解析只在「提交后」由服务端下发；取题阶段下发的题目视图不含 answer / explanation，
 * 否则前端 F12 就能看到答案，练习会失去意义。
 */
import { api } from './api.ts';

export type PracticeRole = 'teacher' | 'student';
export type QuestionType = 'single' | 'multiple' | 'judge';
export type QuestionDifficulty = 'basic' | 'medium' | 'hard';

/** 选项：干扰项可带 reason，用于把「选错」归因到具体误区（没有标注时如实返回空，不编造错因） */
export interface PracticeOption { id: string; text: string; reason?: string }

/** 作答前下发：不含答案与解析 */
export interface PracticeQuestionView {
  id: string;
  order: number;
  type: QuestionType;
  stem: string;
  options: PracticeOption[];
  knowledgePoint: string;
  difficulty: QuestionDifficulty;
}

export interface PracticeSetSummary {
  id: string;
  course: string;
  title: string;
  source: string;
  questionCount: number;
  knowledgePoints: string[];
  attempted: number;
  bestScore: number | null;
  lastAt: number | null;
  openWrong: number;
}

export interface AttemptAnswerInput { questionId: string; choice: string[] }

export interface AttemptResultItem {
  questionId: string;
  stem: string;
  knowledgePoint: string;
  correct: boolean;
  chosen: string[];
  answer: string[];
  explanation: string;
  reason?: string;
}

export interface AttemptResult {
  attemptId: string;
  setId: string;
  setTitle: string;
  score: number;
  correctCount: number;
  total: number;
  createdAt: number;
  elapsedMs: number;
  items: AttemptResultItem[];
  knowledge: { point: string; total: number; correct: number }[];
}

export interface WrongItem {
  questionId: string;
  setId: string;
  setTitle: string;
  stem: string;
  knowledgePoint: string;
  occurrences: number;
  lastAt: number;
  lastChosen: string[];
  answer: string[];
  explanation: string;
  reason?: string;
  resolved: boolean;
}

export interface StudyActivityDay { date: string; attempts: number; questions: number; correct: number }

/** 对话知识点分布：按题库知识点词典匹配提问文本，未归类与多标签都如实计数 */
export interface StudyTopicDistribution {
  prompts: number;
  /** 命中的题库知识点（词典匹配） */
  topics: { point: string; count: number }[];
  unclassified: number;
  multiLabel: number;
  textAvailable: boolean;
}

/** 学习报告：全部字段来自真实记录；无数据时为 0 / null，不生成占位趋势 */
export interface StudyReport {
  generatedAt: number;
  studentId: string;
  practice: { setsAttempted: number; attempts: number; questions: number; correct: number; accuracy: number | null };
  knowledge: { point: string; total: number; correct: number; accuracy: number }[];
  wrong: { open: number; resolved: number; byPoint: { point: string; count: number }[] };
  activity: StudyActivityDay[];
  tutor: { questions: number; days: { date: string; count: number }[]; topics: StudyTopicDistribution };
  notes: string[];
}

export interface PracticeSetCreateInput {
  course: string;
  title: string;
  source?: string;
  questions: {
    type: QuestionType;
    stem: string;
    options: { id: string; text: string; reason?: string }[];
    answer: string[];
    explanation: string;
    knowledgePoint: string;
    difficulty?: QuestionDifficulty;
  }[];
}

/** 身份一律由会话决定：练习与报告接口不再接受前端声明的 role / ownerId */
export function fetchPracticeSets(): Promise<{ items: PracticeSetSummary[] }> {
  return api.get('/practice/sets');
}

export function fetchPracticeSet(
  setId: string,
): Promise<{ set: PracticeSetSummary; questions: PracticeQuestionView[] }> {
  return api.get('/practice/sets/' + encodeURIComponent(setId));
}

export function submitPracticeAttempt(input: {
  setId: string;
  answers: AttemptAnswerInput[];
  elapsedMs?: number;
  /** 只对题目子集计分（变式训练用） */
  questionIds?: string[];
}): Promise<{ attemptId: string; result: AttemptResult }> {
  return api.post('/practice/attempts', input);
}

export interface PracticeVariants {
  questionId: string;
  knowledgePoint: string;
  setId: string;
  setTitle: string;
  questions: PracticeQuestionView[];
  note: string;
}

export function fetchPracticeVariants(questionId: string): Promise<PracticeVariants> {
  return api.get('/practice/variants?questionId=' + encodeURIComponent(questionId));
}

export function fetchWrongBook(
  includeResolved = false,
): Promise<{ items: WrongItem[] }> {
  return api.get('/practice/wrong?includeResolved=' + String(includeResolved));
}

export function resolveWrongItem(questionId: string, resolved: boolean): Promise<{ ok: boolean; resolved: boolean }> {
  return api.post('/practice/wrong/' + encodeURIComponent(questionId) + '/resolve', { resolved });
}

export function fetchStudyReport(): Promise<StudyReport> {
  return api.get('/practice/report');
}

export function createPracticeSet(input: PracticeSetCreateInput): Promise<{ set: PracticeSetSummary }> {
  return api.post('/practice/sets', input);
}

export function removePracticeSet(setId: string): Promise<{ removed: boolean }> {
  return api.post('/practice/sets/' + encodeURIComponent(setId) + '/remove');
}