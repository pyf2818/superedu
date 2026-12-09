/** 认证与会话：登录、当前身份、登出、在线会话清单。身份只有服务端说了算 */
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

export interface SessionRecord {
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  userAgent: string;
  current: boolean;
}

export const auth = {
  login: (input: LoginInput) => api.post<LoginResult>('/auth/login', input),
  logout: () => api.post<{ ok: boolean; revoked: boolean }>('/auth/logout'),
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