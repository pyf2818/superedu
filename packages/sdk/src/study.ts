/** 助学 Agent 接口：学习上下文、把产物存进我的资料、自测错题记入错题本 */
import { api } from './api.ts';
import type { WrongItem } from './practice.ts';

export interface StudyCourseBrief {
  id: string;
  name: string;
  teacherName?: string;
  semester?: string;
}

export interface StudyWeakPoint {
  point: string;
  count: number;
}

/** 学习上下文：全部来自真实记录；没数据就是 0 / 空数组 */
export interface StudyContext {
  courses: StudyCourseBrief[];
  wrongCount: number;
  weakPoints: StudyWeakPoint[];
  kbBases: number;
  generatedAt: number;
}

export function fetchStudyContext(): Promise<StudyContext> {
  return api.get('/study/context');
}

/** 把 Agent 产物（artifacts 里的文件）存一份进「我的资料」 */
export function keepArtifactToLibrary(fileName: string): Promise<{ ok: boolean; name: string; id: string }> {
  return api.post('/study/keep', { fileName });
}

/** 记一条非题库错题（助学 Agent 自测里做错的题）：直接进错题本 */
export function addCustomWrong(input: {
  stem: string;
  knowledgePoint?: string;
  answer?: string[];
  explanation?: string;
}): Promise<{ item: WrongItem }> {
  return api.post('/practice/wrong/custom', input);
}