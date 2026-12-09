/**
 * 脚手架生成器 30 · 知识库管理接口 + 资源面 SDK 协议（M6）
 * 分工：服务层（kb/service.ts）管数据与权限判定，路由层只做入参校验与状态码翻译。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = process.cwd();
const files = [];
const w = (rel, content) => {
  files.push(rel);
  const abs = join(ROOT, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, 'utf8');
};

const A = 'services/api/src/';

w(A + 'routes/kb-manage.ts', `/** 知识库管理：建库 / 改可见性 / 删文档。写操作一律先做归属校验，越权返回 403 而不是静默成功 */
import type { UserRole } from '../../../../packages/sdk/src/index.ts';
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import type { KnowledgeService } from '../kb/service.ts';

function asRole(value: string): UserRole {
  return value === 'student' ? 'student' : 'teacher';
}

/** 非法 role 直接拒绝，避免越权请求伪装成教师 */
function badRole(value: string | null): boolean {
  return value !== null && value !== '' && value !== 'teacher' && value !== 'student';
}

function owner(role: UserRole): string {
  return role === 'student' ? 'u-student-001' : 'u-teacher-001';
}

export function registerKbManageRoutes(router: Router, kb: KnowledgeService): void {
  router.post('/api/v1/kb/bases', async ({ req, res }) => {
    const body = await readBody(req);
    const raw = asString(body.role) || null;
    if (badRole(raw)) {
      sendJson(res, 400, { error: 'bad_role', message: 'role 只能是 teacher 或 student' });
      return;
    }
    const role = asRole(raw ?? 'teacher');
    const name = asString(body.name).trim();
    if (name.length < 2) {
      sendJson(res, 400, { error: 'bad_name', message: '库名至少 2 个字' });
      return;
    }
    // 新建库默认私有：公开必须是教师的主动动作，不能靠默认值泄漏
    const visibility = asString(body.visibility) === 'public' ? 'public' : 'private';
    if (visibility === 'public' && role !== 'teacher') {
      sendJson(res, 403, { error: 'forbidden', message: '学生不能创建公开库' });
      return;
    }
    const course = asString(body.course).trim();
    const base = kb.createBase({ name, ownerId: owner(role), visibility, ...(course ? { course } : {}) });
    sendJson(res, 201, { base, stats: kb.stats() });
  });

  router.post('/api/v1/kb/bases/:id/visibility', async ({ req, res, params }) => {
    const body = await readBody(req);
    const raw = asString(body.role) || null;
    if (badRole(raw)) {
      sendJson(res, 400, { error: 'bad_role', message: 'role 只能是 teacher 或 student' });
      return;
    }
    const role = asRole(raw ?? 'teacher');
    const next = asString(body.visibility) === 'public' ? 'public' : 'private';
    if (next === 'public' && role !== 'teacher') {
      sendJson(res, 403, { error: 'forbidden', message: '只有教师能把库公开给学生' });
      return;
    }
    const base = kb.setVisibility(params.id ?? '', next, owner(role));
    if (!base) {
      sendJson(res, 403, { error: 'forbidden', message: '只能调整自己创建的库' });
      return;
    }
    sendJson(res, 200, { base, stats: kb.stats() });
  });

  router.post('/api/v1/kb/documents/:id/remove', async ({ req, res, params }) => {
    const body = await readBody(req);
    const raw = asString(body.role) || null;
    if (badRole(raw)) {
      sendJson(res, 400, { error: 'bad_role', message: 'role 只能是 teacher 或 student' });
      return;
    }
    const role = asRole(raw ?? 'teacher');
    const ok = kb.removeDoc(params.id ?? '', owner(role));
    if (!ok) {
      sendJson(res, 403, { error: 'forbidden', message: '只能删除自己库里的文档' });
      return;
    }
    sendJson(res, 200, { removed: true, docId: params.id, stats: kb.stats() });
  });
}
`);

w('packages/sdk/src/library.ts', `/** 资源面协议（M6）：知识库管理、产物中心、任务与空间。教师端与学生端共用同一套类型 */
import { api } from './api.ts';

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
}

export function fetchKbBases(role: LibraryRole): Promise<{ items: KbBase[]; stats: KbStats }> {
  return api.get('/kb/bases?role=' + role);
}

export function fetchKbDocs(role: LibraryRole, baseId?: string): Promise<{ items: KbDocSummary[] }> {
  const q = baseId ? '&baseId=' + encodeURIComponent(baseId) : '';
  return api.get('/kb/documents?role=' + role + q);
}

export function createKbBase(input: {
  role: LibraryRole;
  name: string;
  course?: string;
  visibility: KbBaseVisibility;
}): Promise<{ base: KbBase; stats: KbStats }> {
  return api.post('/kb/bases', input);
}

export function setKbBaseVisibility(
  baseId: string,
  role: LibraryRole,
  visibility: KbBaseVisibility,
): Promise<{ base: KbBase; stats: KbStats }> {
  return api.post('/kb/bases/' + baseId + '/visibility', { role, visibility });
}

export function removeKbDoc(docId: string, role: LibraryRole): Promise<{ removed: boolean; stats: KbStats }> {
  return api.post('/kb/documents/' + docId + '/remove', { role });
}

export function uploadKbDoc(input: {
  role: LibraryRole;
  baseId: string;
  title: string;
  text: string;
  mime?: string;
}): Promise<{ docId: string; chunks: number; baseId: string; stats: KbStats }> {
  return api.post('/kb/documents', input);
}

export function searchKb(role: LibraryRole, query: string, baseIds: string[] = []): Promise<{
  query: string;
  role: LibraryRole;
  scopedBases: string[];
  items: KbCitation[];
}> {
  const scoped = baseIds.length ? '&baseIds=' + encodeURIComponent(baseIds.join(',')) : '';
  return api.get('/kb/search?role=' + role + scoped + '&q=' + encodeURIComponent(query));
}

export function fetchArtifacts(): Promise<{ items: ArtifactItem[]; count: number }> {
  return api.get('/artifacts');
}

export function fetchTasks(): Promise<{ items: TaskListItem[]; count: number }> {
  return api.get('/tasks');
}

export function fetchTaskSnapshot(taskId: string): Promise<TaskListItem> {
  return api.get('/tasks/' + taskId);
}

export function cancelTaskRun(taskId: string): Promise<{ ok?: boolean; status?: string }> {
  return api.post('/tasks/' + taskId + '/cancel');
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
`);

console.log('generator 30 (kb manage + library sdk) done, files: ' + files.length);