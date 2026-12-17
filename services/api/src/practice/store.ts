/** 练习与错题持久化：单文件 JSON；答案存在服务端，前端拿不到（取题视图在 service 层剥离） */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type QuestionType = 'single' | 'multiple' | 'judge';
export type QuestionDifficulty = 'basic' | 'medium' | 'hard';

export interface PracticeOption { id: string; text: string; reason?: string }

/** 题目（含答案）：仅存在于服务端状态文件，绝不下发给学生 */
export interface PracticeQuestion {
  id: string;
  setId: string;
  order: number;
  type: QuestionType;
  stem: string;
  options: PracticeOption[];
  answer: string[];
  explanation: string;
  knowledgePoint: string;
  difficulty: QuestionDifficulty;
}

export interface PracticeSet {
  id: string;
  course: string;
  title: string;
  ownerId: string;
  source: string;
  knowledgePoints: string[];
  createdAt: number;
}

export interface AttemptItem { questionId: string; chosen: string[]; correct: boolean }

export interface PracticeAttempt {
  id: string;
  setId: string;
  studentId: string;
  score: number;
  correctCount: number;
  total: number;
  elapsedMs: number;
  items: AttemptItem[];
  createdAt: number;
}

export interface WrongRecord {
  questionId: string;
  studentId: string;
  occurrences: number;
  lastAt: number;
  lastChosen: string[];
  resolvedAt?: number;
  /** 非题库错题（助学 Agent 对话里记下的自测错题）：题干与解析直接随记录存，不再回查题库 */
  custom?: { stem: string; knowledgePoint: string; answer: string[]; explanation: string };
}

export interface PracticeState {
  sets: PracticeSet[];
  questions: PracticeQuestion[];
  attempts: PracticeAttempt[];
  wrongs: WrongRecord[];
}

export interface PracticeStore {
  state: PracticeState;
  save(): void;
}

export function createPracticeStore(file: string, initial: PracticeState): PracticeStore {
  mkdirSync(dirname(file), { recursive: true });
  let state: PracticeState = initial;
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as PracticeState;
      state = {
        sets: parsed.sets ?? [],
        questions: parsed.questions ?? [],
        attempts: parsed.attempts ?? [],
        wrongs: parsed.wrongs ?? [],
      };
    } catch {
      state = initial;
    }
  }
  return {
    get state() {
      return state;
    },
    save() {
      writeFileSync(file, JSON.stringify(state, null, 2), 'utf8');
    },
  };
}