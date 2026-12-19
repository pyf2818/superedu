/** 资源面协议（M6/M7）：知识库管理、产物中心（含版本对比）、任务与空间（含回放）。教师端与学生端共用同一套类型 */
import { api } from './api.ts';
import type { AgentEvent } from './events.ts';

export type LibraryRole = 'teacher' | 'student';
export type KbBaseVisibility = 'public' | 'private';

export interface KbBase {
  id: string;
  name: string;
  ownerId: string;
  visibility: KbBaseVisibility;
  course?: string;
  createdAt: number;
}

export interface KbDocSummary {
  id: string;
  baseId: string;
  title: string;
  mime: string;
  size: number;
  preview: string;
}

export interface KbStats { bases: number; docs: number; chunks: number }

export interface KbCitation { docId: string; docTitle: string; snippet: string }

export interface ArtifactItem {
  name: string;
  size: number;
  updatedAt: number;
  type: string;
  /** 相对后端的原始文件地址，配合 artifactUrl() 使用 */
  url: string;
}

export interface TaskListItem {
  id: string;
  platform: string;
  intent: string;
  prompt: string;
  status: string;
  model?: string;
  summary?: string;
  revisions?: string[];
  plan: { id: string; title: string; status: string; note?: string }[];
  artifacts: { id?: string; name?: string; url: string; kind?: string }[];
  approval?: { approvalId: string; level: string; action: string; preview: string };
  updatedAt?: number;
  createdAt?: number;
  /** 已产出的最后一帧序号：打开记录后追问从这里续流，不重放上一轮 */
  lastSeq?: number;
}

/** 身份由会话决定：知识库接口不再接受前端声明的 role（学生可见性由服务端检索前过滤） */
export function fetchKbBases(): Promise<{ items: KbBase[]; stats: KbStats }> {
  return api.get('/kb/bases');
}

export function fetchKbDocs(baseId?: string): Promise<{ items: KbDocSummary[] }> {
  return api.get('/kb/documents' + (baseId ? '?baseId=' + encodeURIComponent(baseId) : ''));
}

/** 单篇原文（全文，按可见性过滤）：学生端打开老师公开资料时用它 */
export function fetchKbDoc(docId: string): Promise<{ doc: { id: string; baseId: string; title: string; mime: string; size: number; text: string } }> {
  return api.get('/kb/documents/' + encodeURIComponent(docId));
}

export function createKbBase(input: {
  name: string;
  course?: string;
  visibility: KbBaseVisibility;
}): Promise<{ base: KbBase; stats: KbStats }> {
  return api.post('/kb/bases', input);
}

export function setKbBaseVisibility(
  baseId: string,
  visibility: KbBaseVisibility,
): Promise<{ base: KbBase; stats: KbStats }> {
  return api.post('/kb/bases/' + baseId + '/visibility', { visibility });
}

export function removeKbDoc(docId: string): Promise<{ removed: boolean; stats: KbStats }> {
  return api.post('/kb/documents/' + docId + '/remove');
}

export function removeKbBase(baseId: string): Promise<{ removed: boolean; baseId: string; stats: KbStats }> {
  return api.post('/kb/bases/' + baseId + '/remove');
}

export function uploadKbDoc(input: {
  baseId: string;
  title: string;
  text: string;
  mime?: string;
}): Promise<{ docId: string; chunks: number; baseId: string; stats: KbStats }> {
  return api.post('/kb/documents', input);
}

export function searchKb(query: string, baseIds: string[] = []): Promise<{
  query: string;
  role: LibraryRole;
  scopedBases: string[];
  items: KbCitation[];
}> {
  const scoped = baseIds.length ? '&baseIds=' + encodeURIComponent(baseIds.join(',')) : '';
  return api.get('/kb/search?q=' + encodeURIComponent(query) + scoped);
}

export function fetchArtifacts(): Promise<{ items: ArtifactItem[]; count: number }> {
  return api.get('/artifacts');
}

export function fetchTasks(): Promise<{ items: TaskListItem[]; count: number }> {
  return api.get('/tasks');
}

/**
 * 回填一道选择题的答案：模型在 AskUserQuestion 上挂起时，界面用它把任务放行。
 * 找不到对应问题（已超时或已作答）时后端回 404。
 */
export function answerQuestion(
  taskId: string,
  questionId: string,
  answer: string,
): Promise<{ ok: boolean }> {
  return api.post('/tasks/' + encodeURIComponent(taskId) + '/questions/' + encodeURIComponent(questionId), { answer });
}

export function fetchTaskSnapshot(taskId: string): Promise<TaskListItem> {
  return api.get('/tasks/' + taskId);
}

/**
 * 同一任务内继续追问：任务号不变，所以事件流不用重连，新内容续在同一流上。
 * 与「另起一个任务」的区别：计划、历史与产物都接着上一轮。
 */
export function continueTaskRun(
  taskId: string,
  body: { prompt: string; reasoningEffort?: 'low' | 'medium' | 'high' },
): Promise<{ taskId: string; platform: string; model: string; stream: string }> {
  return api.post('/tasks/' + encodeURIComponent(taskId) + '/messages', body);
}

export function cancelTaskRun(taskId: string): Promise<{ ok?: boolean; status?: string }> {
  return api.post('/tasks/' + taskId + '/cancel');
}

/**
 * 断点恢复：服务重启后从落盘检查点接着跑长任务。
 * 任务号不变，产物与计划都从检查点还原，用户不用重新提一遍需求。
 */
export function resumeTaskRun(taskId: string): Promise<{ taskId: string; platform: string; model: string; stream: string }> {
  return api.post('/tasks/' + encodeURIComponent(taskId) + '/resume', {});
}

export function decideTaskApproval(
  taskId: string,
  approvalId: string,
  decision: 'approve' | 'approve_session' | 'reject' | 'read_only',
): Promise<{ ok?: boolean; status?: string }> {
  return api.post('/tasks/' + taskId + '/approvals/' + approvalId, { decision });
}

/** 产物/下载地址：与后端 artifacts 路由对齐 */
export function artifactRawUrl(name: string): string {
  return '/api/v1/artifacts/' + encodeURIComponent(name) + '/raw';
}
/** 任务回放（M7）：帧来自落盘事件日志；source 说明来源，读不到时前端要如实展示 */
export interface ReplayFrame { seq: number; at: number; event: AgentEvent }
export interface TaskReplay {
  taskId: string;
  frames: ReplayFrame[];
  source: 'frames.jsonl' | 'memory' | 'none';
  note: string;
  truncated: boolean;
}
export function fetchTaskReplay(taskId: string): Promise<TaskReplay> {
  return api.get('/tasks/' + taskId + '/replay');
}

/** 产物版本与差异（M7）：同一基名的多次产出归为一组 */
export interface ArtifactVersion { name: string; size: number; updatedAt: number; type: string }
export interface ArtifactVersionGroup { base: string; versions: ArtifactVersion[] }
export function fetchArtifactVersions(): Promise<{ groups: ArtifactVersionGroup[]; comparable: number }> {
  return api.get('/artifacts/versions');
}

export interface DiffRow { type: 'same' | 'add' | 'del'; a?: number; b?: number; text: string }
export interface ArtifactDiff {
  a: string;
  b: string;
  same: number;
  added: number;
  removed: number;
  truncated: boolean;
  degraded: boolean;
  note: string;
  rows: DiffRow[];
}
export function fetchArtifactDiff(a: string, b: string): Promise<ArtifactDiff> {
  return api.get('/artifacts/diff?a=' + encodeURIComponent(a) + '&b=' + encodeURIComponent(b));
}