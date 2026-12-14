/** 认证与会话：登录、注册、游客试用、当前身份、登出、在线会话清单。身份只有服务端说了算 */
import { api } from './api.ts';
import type { SessionUser, UserRole } from './types.ts';

export interface LoginInput {
  account: string;
  password: string;
}

export interface LoginResult {
  user: SessionUser;
  expiresAt: number;
}

/** 自助注册只允许教师与学生：管理与审计由组织目录侧开通，注册页不给这个口子 */
export type RegisterableRole = Extract<UserRole, 'teacher' | 'student'>;

export interface RegisterInput {
  account: string;
  password: string;
  name: string;
  role: RegisterableRole;
}

export interface RegisterResult extends LoginResult {
  /** 注册即登录，服务端会直接下发会话 Cookie */
  user: SessionUser;
}

export interface GuestResult extends LoginResult {
  trial: true;
}

/** 注册口径（口令长度、账号规则）由服务端给出，前端提示不再自己写一套 */
export interface AuthPolicy {
  registerOpen: boolean;
  roles: RegisterableRole[];
  accountPattern: string;
  passwordMin: number;
  passwordMax: number;
  guestAvailable: boolean;
  note: string;
}

export interface SessionRecord {
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  userAgent: string;
  current: boolean;
}

export const auth = {
  login: (input: LoginInput) => api.post<LoginResult>('/auth/login', input),
  /** 注册即登录：服务端 201 后同一响应里已经带好会话 */
  register: (input: RegisterInput) => api.post<RegisterResult>('/auth/register', input),
  /** 游客快速查看：不需要口令，拿到的是 2 小时试用会话（数据不入库） */
  guest: (role: RegisterableRole = 'teacher') => api.post<GuestResult>('/auth/guest', { role }),
  policy: () => api.get<AuthPolicy>('/auth/policy'),
  logout: () => api.post<{ ok: boolean; revoked: boolean; trialCleared?: boolean }>('/auth/logout'),
  me: () => api.get<{ user: SessionUser }>('/auth/me'),
  sessions: () => api.get<{ items: SessionRecord[] }>('/auth/sessions'),
  logoutAll: (keepCurrent = true) =>
    api.post<{ ok: boolean; revoked: number; keepCurrent: boolean }>('/auth/logout-all', { keepCurrent }),
};

const ROLE_LABEL: Record<UserRole, string> = {
  teacher: '教师',
  student: '学生',
  org_admin: '管理员',
  auditor: '审计员',
};

export function roleLabel(role: UserRole): string {
  return ROLE_LABEL[role] ?? role;
}

/** 管理/审计属于「教职侧」：可见治理数据，但不拥有教师的教学资料归属 */
export function isStaff(role: UserRole): boolean {
  return role === 'org_admin' || role === 'auditor';
}

/** 侧栏/顶栏展示用的两行身份文案：与组织目录保持同一口径 */
export function userSubLabel(user: SessionUser): string {
  return roleLabel(user.role) + (user.orgName ? ' · ' + user.orgName : '');
}

/** 游客与只读账号的界面提示：让「数据不会保存」这件事在界面上说清楚，而不是等用户发现丢了 */
export function sessionBadge(user: SessionUser | null): string {
  if (!user) return '';
  if (user.guest) return '游客试用 · 数据不入库';
  if (user.readOnly) return '只读账号';
  return '';
}