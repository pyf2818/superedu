/**
 * 用户广场协议：发布 / 点赞 / 评论 / 收藏 / 关注。
 * 身份约定（统一认证起）：作者/点赞人/收藏人一律由会话决定，前端不再传 role。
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

/** 作品的公开信息：不含 HTML 正文（正文只在沙箱预览时按需取，避免列表接口被大文件撑爆） */
export interface PlazaWorkInfo {
  kind: 'html';
  bytes: number;
  forkedFrom?: { postId: string; title: string; authorId: string; authorName: string };
  forkedAt?: number;
}

/** 帖子配图：url 为内联 data URL（本地工具应用，不依赖任何对象存储） */
export interface PlazaImage {
  id: string;
  name: string;
  url: string;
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
  /** 交互式作品：可沙箱预览、可一键 Fork */
  work?: PlazaWorkInfo;
  /** 帖子配图（可选，最多 6 张） */
  images?: PlazaImage[];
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
  tag?: string;
  q?: string;
  authorId?: string;
  onlyFavorites?: boolean;
  onlyFollowing?: boolean;
}

export type PlazaReportTarget = 'post' | 'comment';
export type PlazaReportStatus = 'pending' | 'upheld' | 'dismissed';

/** 一条举报：与内容安全复核单一一对应；upheld＝举报成立（内容已下架），dismissed＝举报不成立 */
export interface PlazaReport {
  id: string;
  targetType: PlazaReportTarget;
  targetId: string;
  postId: string;
  reporterId: string;
  reporterName: string;
  reason: string;
  at: number;
  reviewId: string;
  status: PlazaReportStatus;
  decidedBy?: string;
  decidedAt?: number;
}

export interface PlazaReportHit { word: string; level: string; reason: string }

function queryString(q: PlazaQuery): string {
  const parts: string[] = [];
  if (q.tag) parts.push('tag=' + encodeURIComponent(q.tag));
  if (q.q) parts.push('q=' + encodeURIComponent(q.q));
  if (q.authorId) parts.push('authorId=' + encodeURIComponent(q.authorId));
  if (q.onlyFavorites) parts.push('onlyFavorites=1');
  if (q.onlyFollowing) parts.push('onlyFollowing=1');
  return parts.length ? '?' + parts.join('&') : '';
}

export function fetchPlazaPosts(q: PlazaQuery = {}): Promise<{ items: PlazaPost[]; tags: string[]; me: PlazaMe }> {
  return api.get('/plaza/posts' + queryString(q));
}

export function fetchPlazaPost(id: string): Promise<{ post: PlazaPost; comments: PlazaComment[] }> {
  return api.get('/plaza/posts/' + encodeURIComponent(id));
}

export function createPlazaPost(input: {
  title: string;
  body: string;
  tags: string[];
  visibility: 'public' | 'course';
  /** 交互式作品正文：给了就作为可沙箱预览、可 Fork 的作品发布 */
  workHtml?: string;
  /** 配图：data URL 数组（最多 6 张） */
  images?: string[];
}): Promise<{ post: PlazaPost }> {
  return api.post('/plaza/posts', input);
}

/** Fork 记录：把作品复制进自己的工作区产物目录后返回落点 */
export interface PlazaForkResult {
  forkId: string;
  postId: string;
  postTitle: string;
  authorName: string;
  artifactName: string;
  bytes: number;
  forkedAt: number;
}

export function forkPlazaPost(postId: string): Promise<{ fork: PlazaForkResult; note: string }> {
  return api.post('/plaza/posts/' + encodeURIComponent(postId) + '/fork', {});
}

export function fetchPlazaForks(): Promise<{ items: PlazaForkResult[]; count: number }> {
  return api.get('/plaza/forks');
}

/** 作品沙箱预览地址：服务端带 CSP sandbox 头下发，浏览器把它锁在无同源能力的沙箱里 */
export function plazaWorkPreviewUrl(postId: string): string {
  return api.url('/plaza/posts/' + encodeURIComponent(postId) + '/preview');
}

export function togglePlazaLike(postId: string): Promise<{ post: PlazaPost }> {
  return api.post('/plaza/posts/' + encodeURIComponent(postId) + '/like');
}

export function togglePlazaFavorite(postId: string): Promise<{ post: PlazaPost }> {
  return api.post('/plaza/posts/' + encodeURIComponent(postId) + '/favorite');
}

export function addPlazaComment(input: {
  postId: string;
  body: string;
  parentId?: string;
}): Promise<{ comment: PlazaComment; post: PlazaPost }> {
  const { postId, ...rest } = input;
  return api.post('/plaza/posts/' + encodeURIComponent(postId) + '/comments', rest);
}

export function togglePlazaFollow(targetId: string): Promise<{ me: PlazaMe }> {
  return api.post('/plaza/users/' + encodeURIComponent(targetId) + '/follow');
}

export function removePlazaPost(postId: string): Promise<{ removed: boolean; postId: string }> {
  return api.post('/plaza/posts/' + postId + '/remove');
}

export function fetchPlazaMe(): Promise<{ me: PlazaMe }> {
  return api.get('/plaza/me');
}

/** 举报内容：只登记与排队，不自动下架；复核结论由管理端给出 */
export function reportPlazaContent(input: {
  targetType: PlazaReportTarget;
  targetId: string;
  reason: string;
}): Promise<{ report: PlazaReport; reviewId: string; hits: PlazaReportHit[]; note: string }> {
  return api.post('/plaza/reports', input);
}

export function fetchPlazaReports(all = false): Promise<{ items: PlazaReport[]; count: number; pending: number }> {
  return api.get('/plaza/reports' + (all ? '?all=1' : ''));
}