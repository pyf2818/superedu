/**
 * 会话状态（教师端唯一入口）：任何页面都从这里读身份，不在组件里自己发请求。
 * 身份来自服务端会话（HttpOnly Cookie），前端不再声明 role/ownerId。
 */
import { ref } from 'vue';
import { auth, UNAUTHORIZED_EVENT, userSubLabel, type SessionUser } from '@superedu/sdk';

export const session = ref<SessionUser | null>(null);
export const authReady = ref(false);
export const authError = ref('');

/** 登录页展示的演示账号：口令与 auth 用户目录种子一致，仅用于校内试点 */
export const DEMO_ACCOUNTS: Array<{ account: string; password: string; label: string }> = [
  { account: 'zhang.teacher', password: 'Teach@2026', label: '张老师 · 软件技术' },
  { account: 'li.teacher', password: 'Teach@2026', label: '李老师 · 计算机网络技术' },
];

export function userLabel(user: SessionUser | null): { name: string; subLabel: string } {
  if (!user) return { name: '', subLabel: '' };
  return { name: user.name, subLabel: userSubLabel(user) };
}

export async function loadSession(): Promise<void> {
  try {
    session.value = (await auth.me()).user;
  } catch {
    // 未登录就是 null：不把网络错误伪装成登录态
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

/** 任意请求收到 401 时回到登录页：集中处理，避免每处各自弹窗 */
export function bindUnauthorized(): void {
  const target = globalThis as { addEventListener?: (type: string, cb: () => void) => void };
  target.addEventListener?.(UNAUTHORIZED_EVENT, () => {
    session.value = null;
    authError.value = '会话已过期，请重新登录';
  });
}