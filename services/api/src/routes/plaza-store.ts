/** 广场状态：落工作区 .data/plaza/state.json；只做数据读写与按身份投影，不碰 HTTP */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PlazaAuthor, PlazaComment, PlazaMe, PlazaPost, PlazaRole } from '../../../../packages/sdk/src/index.ts';

/** 作品体积上限：防止有人把整个构建产物塞进来（发布与 Fork 共用同一口径） */
export const MAX_WORK_BYTES = 256 * 1024;

/** 交互式作品：HTML 正文 + 溯源信息。正文只在沙箱预览时按需下发，不进列表接口 */
export interface PlazaWork {
  kind: 'html';
  html: string;
  bytes: number;
  /** Fork 溯源：这份作品是从谁的哪条帖子复制来的 */
  forkedFrom?: { postId: string; title: string; authorId: string; authorName: string };
  forkedAt?: number;
}

/** 一次 Fork 的落账记录：谁在什么时候把哪条作品复制进了自己的工作区 */
export interface PlazaFork {
  id: string;
  postId: string;
  postTitle: string;
  authorId: string;
  authorName: string;
  forkerId: string;
  forkerName: string;
  artifactName: string;
  bytes: number;
  at: number;
}

export type StoredPost = PlazaPost & { likedBy?: string[]; work?: PlazaWork };

export type ReportTarget = 'post' | 'comment';
export type ReportStatus = 'pending' | 'upheld' | 'dismissed';

/** 一条举报：与内容安全复核队列里的单号一一对应，裁决结果回写到这里 */
export interface StoredReport {
  id: string;
  targetType: ReportTarget;
  targetId: string;
  postId: string;
  reporterId: string;
  reporterName: string;
  reason: string;
  at: number;
  reviewId: string;
  status: ReportStatus;
  decidedBy?: string;
  decidedAt?: number;
}

export interface PlazaState {
  posts: StoredPost[];
  comments: PlazaComment[];
  users: Record<string, PlazaMe>;
  reports: StoredReport[];
  forks: PlazaFork[];
}

export const IDENTITIES: Record<PlazaRole, PlazaAuthor> = {
  teacher: { id: 'u-teacher-001', name: '陈老师', role: 'teacher', subLabel: '教师 · 信息工程学院' },
  student: { id: 'u-student-001', name: '小林', role: 'student', subLabel: '学生 · 计算机应用技术 2301' },
};
/** 广场里的当前用户：由会话身份投影而来 */
export interface PlazaViewer {
  id: string;
  name: string;
  role: PlazaRole;
  subLabel: string;
}

export const ORG: PlazaAuthor = { id: 'u-org-001', name: '平台小助手', role: 'org', subLabel: '平台公告' };

function stateFile(root: string): string {
  const dir = join(root, '.data', 'plaza');
  mkdirSync(dir, { recursive: true });
  return join(dir, 'state.json');
}

/** 首次使用写入一条平台公告：这是真实的产品说明，不是伪造的用户内容 */
function seed(): PlazaState {
  const now = new Date().toISOString();
  return {
    posts: [{
      id: 'post-notice-001',
      title: '广场使用说明：先看来源，再谈结论',
      body: '这里是教师与学生的公开交流区。发布内容默认对全校可见；涉及学生个人信息、未公开赛题与内部材料请勿上传。\n\n提问建议写清课程、进度与已经尝试过的做法，便于他人给出可执行建议。平台小助手只发布公告，不参与讨论。',
      tags: ['公告', '使用说明'],
      visibility: 'public',
      author: ORG,
      createdAt: now,
      likeCount: 0, likedBy: [], favoriteCount: 0, favoritedByMe: false, commentCount: 0, likedByMe: false,
    }],
    comments: [],
    reports: [],
    forks: [],
    users: {
      [IDENTITIES.teacher.id]: { id: IDENTITIES.teacher.id, name: IDENTITIES.teacher.name, role: 'teacher', following: [ORG.id], favorites: [] },
      [IDENTITIES.student.id]: { id: IDENTITIES.student.id, name: IDENTITIES.student.name, role: 'student', following: [ORG.id], favorites: [] },
    },
  };
}

export function load(root: string): PlazaState {
  const file = stateFile(root);
  if (!existsSync(file)) {
    const fresh = seed();
    writeFileSync(file, JSON.stringify(fresh, null, 2), 'utf8');
    return fresh;
  }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as PlazaState;
    raw.posts ??= [];
    raw.comments ??= [];
    raw.users ??= {};
    raw.reports ??= [];
    raw.forks ??= [];
    return raw;
  } catch {
    return seed();
  }
}

export function save(root: string, state: PlazaState): void {
  writeFileSync(stateFile(root), JSON.stringify(state, null, 2), 'utf8');
}

export function me(state: PlazaState, viewer: PlazaViewer): PlazaMe {
  state.users[viewer.id] ??= { id: viewer.id, name: viewer.name, role: viewer.role, following: [ORG.id], favorites: [] };
  return state.users[viewer.id] as PlazaMe;
}

/** 按当前身份投影帖子：点赞/收藏属于「我的视角」，不能塞回帖子本身 */
export function project(state: PlazaState, post: StoredPost, viewer: PlazaMe): PlazaPost {
  const { likedBy, work, ...rest } = post;
  const likes = likedBy ?? [];
  return {
    ...rest,
    likeCount: likes.length,
    favoriteCount: likes.length,
    likedByMe: likes.includes(viewer.id),
    favoritedByMe: viewer.favorites.includes(post.id),
    commentCount: state.comments.filter((c) => c.postId === post.id).length,
    // 作品正文不进列表接口：几十 KB 的 HTML 会把整个列表拖垮，正文按需走沙箱预览
    ...(work
      ? {
          work: {
            kind: work.kind,
            bytes: work.bytes,
            ...(work.forkedFrom ? { forkedFrom: work.forkedFrom } : {}),
            ...(work.forkedAt ? { forkedAt: work.forkedAt } : {}),
          },
        }
      : {}),
  };
}

export function find(state: PlazaState, id: string): StoredPost | undefined {
  return state.posts.find((p) => p.id === id);
}
export function findComment(state: PlazaState, id: string): PlazaComment | undefined {
  return state.comments.find((c) => c.id === id);
}

/** 同一举报人对同一对象只允许一条待处理举报，避免刷队列 */
export function pendingReport(state: PlazaState, reporterId: string, targetId: string): StoredReport | undefined {
  return state.reports.find((r) => r.status === 'pending' && r.reporterId === reporterId && r.targetId === targetId);
}

export interface ModerationOutcome { ok: boolean; message: string; removed: boolean }

/**
 * 复核裁决回写广场：驳回（rejected）＝内容下架（帖子连评论一起清，评论只删该条）；
 * 放行（approved）＝举报不成立，对象保留。两条路径都会更新举报单状态，不静默吞掉结论。
 */
export function applyModeration(root: string, targetType: ReportTarget, targetId: string, upheld: boolean, actorId: string): ModerationOutcome {
  const state = load(root);
  const reports = state.reports.filter((r) => r.targetId === targetId && r.status === 'pending');
  for (const report of reports) {
    report.status = upheld ? 'upheld' : 'dismissed';
    report.decidedBy = actorId;
    report.decidedAt = Date.now();
  }
  let removed = false;
  if (upheld) {
    if (targetType === 'post') {
      const post = find(state, targetId);
      if (post) {
        state.posts = state.posts.filter((p) => p.id !== post.id);
        state.comments = state.comments.filter((c) => c.postId !== post.id);
        for (const user of Object.values(state.users)) user.favorites = user.favorites.filter((id) => id !== post.id);
        removed = true;
      }
    } else if (targetType === 'comment') {
      const before = state.comments.length;
      state.comments = state.comments.filter((c) => c.id !== targetId);
      removed = state.comments.length !== before;
    }
  }
  save(root, state);
  return {
    ok: true,
    message: upheld
      ? (removed ? '已按复核结论下架该内容' : '已记录结论，但对象已不存在（可能事先被作者撤回）')
      : '举报不成立，内容保留',
    removed,
  };
}