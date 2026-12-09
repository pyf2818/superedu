/**
 * 会话状态（管理端唯一入口）：治理数据只对管理与审计角色开放，
 * 但「是否放行」由服务端角色策略判定，前端这里只负责展示身份与守卫入口。
 */
import { ref } from 'vue';
import { auth, isStaff, UNAUTHORIZED_EVENT, userSubLabel, type SessionUser } from '@superedu/sdk';

export const session = ref<SessionUser | null>(null);
export const authReady = ref(false);
export const authError = ref('');

/** 登录页展示的演示账号：与 auth 用户目录种子一致，仅用于校内试点 */
export const DEMO_ACCOUNTS: Array<{ account: string; password: string; label: string }> = [
  { account: 'admin.ict', password: 'Admin@2026', label: '管理员 · 信息工程学院' },
  { account: 'auditor.ict', password: 'Audit@2026', label: '审计员 · 信息工程学院' },
];

export function userLabel(user: SessionUser | null): { name: string; subLabel: string } {
  if (!user) return { name: '', subLabel: '' };
  return { name: user.name, subLabel: userSubLabel(user) };
}

export function hasStaffSession(): boolean {
  return session.value !== null && isStaff(session.value.role);
}

export async function loadSession(): Promise<void> {
  try {
    session.value = (await auth.me()).user;
  } catch {
    session.value = null;
  } finally {
    authReady.value = true;
  }
}

export async function signIn(account: string, password: string): Promise<boolean> {
  authError.value = '';
  try {
    const user = (await auth.login({ account, password })).user;
    if (!isStaff(user.role)) {
      // 登录本身是成功的：如实说明该端不面向该角色，并立刻登出，避免留下可用会话
      await auth.logout();
      session.value = null;
      authError.value = '本端只对管理与审计角色开放；教师请用教师端，学生请用学生端';
      return false;
    }
    session.value = user;
    return true;
  } catch (err) {
    authError.value = err instanceof Error ? err.message : '登录失败，请重试';
    return false;
  }
}

export async function signOut(): Promise<void> {
  try {
    await auth.logout();
  } finally {
    session.value = null;
  }
}

export function bindUnauthorized(): void {
  const target = globalThis as { addEventListener?: (type: string, cb: () => void) => void };
  target.addEventListener?.(UNAUTHORIZED_EVENT, () => {
    session.value = null;
    authError.value = '会话已过期，请重新登录';
  });
}