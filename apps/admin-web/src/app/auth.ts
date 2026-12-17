/**
 * 会话状态（管理端唯一入口）：治理数据只对管理与审计角色开放，
 * 但「是否放行」由服务端角色策略判定，前端这里只负责展示身份与守卫入口。
 */
import { ref } from 'vue';
import { auth, isStaff, UNAUTHORIZED_EVENT, userSubLabel, type DemoAccount, type SessionUser } from '@superedu/sdk';

export const session = ref<SessionUser | null>(null);
export const authReady = ref(false);
export const authError = ref('');

/**
 * 登录页展示的演示账号：只给账号名与说明。
 * 口令不写进前端源码——构建产物 dist/assets/*.js 是公开可下载的，写进去等于公开管理员口令。
 * 服务端开启试点开关后，口令才由 /auth/demo-accounts 下发（见 loadDemoAccounts）。
 */
export const DEMO_ACCOUNTS: Array<{ account: string; label: string }> = [
  { account: 'admin.ict', label: '管理员 · 信息工程学院' },
  { account: 'auditor.ict', label: '审计员 · 信息工程学院' },
];

/** 实际展示的清单：服务端开了演示开关就用服务端下发的，否则沿用上面的账号名 */
export const demoAccounts = ref<DemoAccount[]>([...DEMO_ACCOUNTS]);

/** 取服务端的演示账号清单：没开开关就只留账号名，不显示任何口令 */
export async function loadDemoAccounts(): Promise<void> {
  try {
    const res = await auth.demoAccounts('staff');
    if (res.items.length) demoAccounts.value = res.items;
  } catch {
    // 后端没起或没开演示开关：沿用本地的账号名清单
  }
}

export function userLabel(user: SessionUser | null): { name: string; subLabel: string } {
  if (!user) return { name: '', subLabel: '' };
  return { name: user.name, subLabel: userSubLabel(user) };
}

export function hasStaffSession(): boolean {
  return session.value !== null && isStaff(session.value.role);
}

export async function loadSession(): Promise<void> {
  try {
    const user = (await auth.me()).user;
    // 同一主机的教师/学生会话 Cookie 会带到本端：非管理角色不放行，也不渲染治理外壳
    if (!isStaff(user.role)) {
      session.value = null;
      authError.value = '本端只对管理与审计角色开放；教师请用教师端，学生请用学生端';
      return;
    }
    session.value = user;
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
  // 先清本地会话：界面立即切回登录页，不因登出请求悬挂而卡住
  session.value = null;
  try {
    await Promise.race([
      auth.logout(),
      new Promise<void>((resolve) => { setTimeout(resolve, 2000); }),
    ]);
  } catch {
    // 已退出：服务端确认失败不打断用户
  }
}

export function bindUnauthorized(): void {
  const target = globalThis as { addEventListener?: (type: string, cb: () => void) => void };
  target.addEventListener?.(UNAUTHORIZED_EVENT, () => {
    // 只有本来就有会话才提示「会话已过期」：首屏未登录时的 401 不该在登录页报红
    const hadSession = session.value !== null;
    session.value = null;
    if (hadSession) authError.value = '会话已过期，请重新登录';
  });
}