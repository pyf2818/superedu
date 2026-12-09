/**
 * 会话状态（学生端唯一入口）：身份只来自服务端会话，前端不声明 role/ownerId。
 * 学生端能看到什么，由服务端按会话过滤，不靠这里的代码自律。
 */
import { ref } from 'vue';
import { auth, UNAUTHORIZED_EVENT, userSubLabel, type SessionUser } from '@superedu/sdk';

export const session = ref<SessionUser | null>(null);
export const authReady = ref(false);
export const authError = ref('');

/** 登录页展示的演示账号：与 auth 用户目录种子一致，仅用于校内试点 */
export const DEMO_ACCOUNTS: Array<{ account: string; password: string; label: string }> = [
  { account: 'lin.student', password: 'Study@2026', label: '小林 · 软件2302' },
  { account: 'zhou.student', password: 'Study@2026', label: '小周 · 网络2303' },
];

export function userLabel(user: SessionUser | null): { name: string; subLabel: string } {
  if (!user) return { name: '', subLabel: '' };
  return { name: user.name, subLabel: userSubLabel(user) };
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
    session.value = (await auth.login({ account, password })).user;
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