/**
 * 脚手架生成器 24 · 用户广场与设置中心的协议层（M5）
 * 放 SDK 而不是各端各写一份：教师端与学生端引用同一套类型与路径，后端改一处两端同步。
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

const S = 'packages/sdk/src/';

/* -------------------------------------------------------------------- plaza.ts */
w(S + 'plaza.ts', `/**
 * 用户广场协议：发布 / 点赞 / 评论 / 收藏 / 关注。
 * 身份约定沿用后端既有做法：role → 演示身份（u-teacher-001 / u-student-001），
 * 真实登录态在认证里程碑接入后只需替换这一层，界面不用改。
 */
import { api } from './api.ts';

export type PlazaRole = 'teacher' | 'student';
export type PlazaAuthorRole = PlazaRole | 'org';

export interface PlazaAuthor {
  id: string;
  name: string;
  role: PlazaAuthorRole;
  subLabel?: string;
}

export interface PlazaPost {
  id: string;
  title: string;
  body: string;
  tags: string[];
  visibility: 'public' | 'course';
  author: PlazaAuthor;
  createdAt: string;
  likeCount: number;
  likedByMe: boolean;
  favoriteCount: number;
  favoritedByMe: boolean;
  commentCount: number;
}

export interface PlazaComment {
  id: string;
  postId: string;
  parentId?: string;
  body: string;
  author: PlazaAuthor;
  createdAt: string;
}

/** 我的广场状态：关注了谁、收藏了哪些帖子 */
export interface PlazaMe {
  id: string;
  name: string;
  role: PlazaRole;
  following: string[];
  favorites: string[];
}

export interface PlazaQuery {
  role: PlazaRole;
  tag?: string;
  q?: string;
  authorId?: string;
  onlyFavorites?: boolean;
  onlyFollowing?: boolean;
}

function queryString(q: PlazaQuery): string {
  const parts = ['role=' + q.role];
  if (q.tag) parts.push('tag=' + encodeURIComponent(q.tag));
  if (q.q) parts.push('q=' + encodeURIComponent(q.q));
  if (q.authorId) parts.push('authorId=' + encodeURIComponent(q.authorId));
  if (q.onlyFavorites) parts.push('onlyFavorites=1');
  if (q.onlyFollowing) parts.push('onlyFollowing=1');
  return '?' + parts.join('&');
}

export function fetchPlazaPosts(q: PlazaQuery): Promise<{ items: PlazaPost[]; tags: string[]; me: PlazaMe }> {
  return api.get('/plaza/posts' + queryString(q));
}

export function fetchPlazaPost(id: string, role: PlazaRole): Promise<{ post: PlazaPost; comments: PlazaComment[] }> {
  return api.get('/plaza/posts/' + encodeURIComponent(id) + '?role=' + role);
}

export function createPlazaPost(input: {
  role: PlazaRole;
  title: string;
  body: string;
  tags: string[];
  visibility: 'public' | 'course';
}): Promise<{ post: PlazaPost }> {
  return api.post('/plaza/posts', input);
}

export function togglePlazaLike(postId: string, role: PlazaRole): Promise<{ post: PlazaPost }> {
  return api.post('/plaza/posts/' + encodeURIComponent(postId) + '/like', { role });
}

export function togglePlazaFavorite(postId: string, role: PlazaRole): Promise<{ post: PlazaPost }> {
  return api.post('/plaza/posts/' + encodeURIComponent(postId) + '/favorite', { role });
}

export function addPlazaComment(input: {
  postId: string;
  role: PlazaRole;
  body: string;
  parentId?: string;
}): Promise<{ comment: PlazaComment; post: PlazaPost }> {
  const { postId, ...rest } = input;
  return api.post('/plaza/posts/' + encodeURIComponent(postId) + '/comments', rest);
}

export function togglePlazaFollow(targetId: string, role: PlazaRole): Promise<{ me: PlazaMe }> {
  return api.post('/plaza/users/' + encodeURIComponent(targetId) + '/follow', { role });
}

export function removePlazaPost(postId: string, role: PlazaRole): Promise<{ removed: boolean; postId: string }> {
  return api.post('/plaza/posts/' + postId + '/remove', { role });
}

export function fetchPlazaMe(role: PlazaRole): Promise<{ me: PlazaMe }> {
  return api.get('/plaza/me?role=' + role);
}
`);

/* ----------------------------------------------------------------- settings.ts */
w(S + 'settings.ts', `/**
 * 设置中心协议：外观 / 模型与算力 / 通知 / 隐私与数据。
 * 安全约定：密钥只上行、不下行。读取接口只返回 hasKey 与掩码，明文永不出后端。
 */
import { api } from './api.ts';

export type ThemePref = 'system' | 'light' | 'dark';
export type ModelProvider = 'offline-script' | 'openai-compat' | 'ollama' | 'custom';

export interface ModelPref {
  provider: ModelProvider;
  model: string;
  baseUrl: string;
  /** 是否已保存密钥（明文不返回） */
  hasKey: boolean;
  keyMasked?: string;
  /** 密钥保存时间，便于判断是否过期需要轮换 */
  keySavedAt?: string;
  kind: 'remote' | 'local';
}

export interface NotificationPref {
  taskDone: boolean;
  approvalNeeded: boolean;
  plazaReply: boolean;
  competitionDeadline: boolean;
}

export interface PrivacyPref {
  plazaPublishPublic: boolean;
  kbPublicRead: boolean;
  sendDiagnostics: boolean;
}

export interface UserPrefs {
  role: 'teacher' | 'student';
  theme: ThemePref;
  locale: 'zh-CN' | 'en-US';
  model: ModelPref;
  notifications: NotificationPref;
  privacy: PrivacyPref;
  updatedAt: string;
}

export interface ModelStatus {
  /** 当前进程实际生效的模型（来自环境变量或工作区里保存的配置） */
  activeLabel: string;
  /** 保存的配置是否已生效（未生效通常是因为服务尚未重启） */
  applied: boolean;
  /** 是否保存过外部模型档案；未保存时界面不应提示“尚未生效” */
  savedProfile: boolean;
  hint: string;
}

export interface ModelTestResult {
  status: 'ok' | 'failed' | 'skipped';
  detail: string;
  latencyMs?: number;
}

export type SettingsPatch = Partial<Pick<UserPrefs, 'theme' | 'locale' | 'model' | 'notifications' | 'privacy'>>;

export function fetchPrefs(role: 'teacher' | 'student'): Promise<{ prefs: UserPrefs; status: ModelStatus }> {
  return api.get('/settings/prefs?role=' + role);
}

export function savePrefs(
  role: 'teacher' | 'student',
  patch: Partial<Pick<UserPrefs, 'theme' | 'locale' | 'model' | 'notifications' | 'privacy'>>,
): Promise<{ prefs: UserPrefs; status: ModelStatus }> {
  return api.post('/settings/prefs', { role, patch });
}

export function setModelKey(
  role: 'teacher' | 'student',
  action: 'set' | 'clear',
  apiKey?: string,
): Promise<{ model: ModelPref; status: ModelStatus }> {
  return api.post('/settings/model-key', { role, action, apiKey });
}

export function testModel(
  role: 'teacher' | 'student',
): Promise<{ result: ModelTestResult }> {
  return api.post('/settings/model-test', { role });
}
`);

console.log('generator 24 (plaza + settings sdk) done, files: ' + files.length);