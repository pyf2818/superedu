/**
 * 脚手架生成器 29 · 用户广场的路由与存储分层（M5 收尾）
 * 背景：广场路由 + 存储写在一个文件里触及 300 行硬上限，按项目规范拆成
 *   routes/plaza-store.ts  状态与投影（纯数据，不认识 HTTP 语义）
 *   routes/plaza.ts        路由与校验（只做入参校验 + 调 store）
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

const R = 'services/api/src/';

w(R + 'routes/plaza-store.ts', `/** 广场状态：落工作区 .data/plaza/state.json；只做数据读写与按身份投影，不碰 HTTP */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import { sendJson } from '../http/respond.ts';
import type { PlazaAuthor, PlazaComment, PlazaMe, PlazaPost, PlazaRole } from '../../../../packages/sdk/src/index.ts';

export type StoredPost = PlazaPost & { likedBy?: string[] };

export interface PlazaState {
  posts: StoredPost[];
  comments: PlazaComment[];
  users: Record<string, PlazaMe>;
}

export const IDENTITIES: Record<PlazaRole, PlazaAuthor> = {
  teacher: { id: 'u-teacher-001', name: '陈老师', role: 'teacher', subLabel: '教师 · 信息工程学院' },
  student: { id: 'u-student-001', name: '小林', role: 'student', subLabel: '学生 · 计算机应用技术 2301' },
};
export const ORG: PlazaAuthor = { id: 'u-org-001', name: '平台小助手', role: 'org', subLabel: '平台公告' };

export function role(arg: string): PlazaRole {
  return arg === 'student' ? 'student' : 'teacher';
}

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
      body: '这里是教师与学生的公开交流区。发布内容默认对全校可见；涉及学生个人信息、未公开赛题与内部材料请勿上传。\\n\\n提问建议写清课程、进度与已经尝试过的做法，便于他人给出可执行建议。平台小助手只发布公告，不参与讨论。',
      tags: ['公告', '使用说明'],
      visibility: 'public',
      author: ORG,
      createdAt: now,
      likeCount: 0, likedBy: [], favoriteCount: 0, favoritedByMe: false, commentCount: 0, likedByMe: false,
    }],
    comments: [],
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
    return raw;
  } catch {
    return seed();
  }
}

export function save(root: string, state: PlazaState): void {
  writeFileSync(stateFile(root), JSON.stringify(state, null, 2), 'utf8');
}

export function me(state: PlazaState, who: PlazaRole): PlazaMe {
  const identity = IDENTITIES[who];
  state.users[identity.id] ??= { id: identity.id, name: identity.name, role: who, following: [ORG.id], favorites: [] };
  return state.users[identity.id] as PlazaMe;
}

/** 按当前身份投影帖子：点赞/收藏属于「我的视角」，不能塞回帖子本身 */
export function project(state: PlazaState, post: StoredPost, viewer: PlazaMe): PlazaPost {
  const { likedBy, ...rest } = post;
  const likes = likedBy ?? [];
  return {
    ...rest,
    likeCount: likes.length,
    favoriteCount: likes.length,
    likedByMe: likes.includes(viewer.id),
    favoritedByMe: viewer.favorites.includes(post.id),
    commentCount: state.comments.filter((c) => c.postId === post.id).length,
  };
}

export function find(state: PlazaState, id: string): StoredPost | undefined {
  return state.posts.find((p) => p.id === id);
}

/** 未传 role 视为教师；但明确传了非法值必须报错，不能静默降级成教师身份 */
export function sendBadRole(res: ServerResponse): void {
  sendJson(res, 400, { error: 'bad_role', message: 'role 只能是 teacher 或 student' });
}

export function badRole(value: string | null): boolean {
  return value !== null && value !== '' && value !== 'teacher' && value !== 'student';
}
`);

console.log('generator 29 (plaza store) done, files: ' + files.length);