/**
 * 会话状态（教师端唯一入口）：任何页面都从这里读身份，不在组件里自己发请求。
 * 身份来自服务端会话（HttpOnly Cookie），前端不再声明 role/ownerId。
 */
import { ref } from 'vue';
import { auth, UNAUTHORIZED_EVENT, userSubLabel, type DemoAccount, type RegisterInput, type RegisterableRole, type SessionUser } from '@superedu/sdk';

export const session = ref<SessionUser | null>(null);
export const authReady = ref(false);
export const authError = ref('');
export const authNotice = ref('');

/**
 * 登录页展示的演示账号：只给账号名与说明。
 * 口令不写进前端源码——构建产物 dist/assets/*.js 是公开可下载的，写进去等于公开教师口令。
 * 服务端开启试点开关后，口令才由 /auth/demo-accounts 下发（见 loadDemoAccounts）。
 */
export const DEMO_ACCOUNTS: Array<{ account: string; label: string }> = [
  { account: 'zhang.teacher', label: '张老师 · 软件技术' },
  { account: 'li.teacher', label: '李老师 · 计算机网络技术' },
  { account: 'guest.demo', label: '演示账号（测试阶段，功能不受限）' },
];

/** 实际展示的清单：服务端开了演示开关就用服务端下发的，否则沿用上面的账号名 */
export const demoAccounts = ref<DemoAccount[]>([...DEMO_ACCOUNTS]);

/** 取服务端的演示账号清单：没开开关就只留账号名，不显示任何口令 */
export async function loadDemoAccounts(): Promise<void> {
  try {
    const res = await auth.demoAccounts('teacher');
    if (res.items.length) demoAccounts.value = res.items;
  } catch {
    // 后端没起或没开演示开关：沿用本地的账号名清单
  }
}

/** 教师端的自助注册只建教师账号：学生请到学生端注册，避免同一个人在两端各有一份身份 */
export const REGISTER_ROLE: RegisterableRole = 'teacher';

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
  authNotice.value = '';
  try {
    session.value = (await auth.login({ account, password })).user;
    return true;
  } catch (err) {
    authError.value = err instanceof Error ? err.message : '登录失败，请重试';
    return false;
  }
}

/** 注册即登录：服务端 201 时会直接下发会话 Cookie，这里只负责把身份落到 session */
export async function signUp(input: RegisterInput): Promise<boolean> {
  authError.value = '';
  authNotice.value = '';
  try {
    session.value = (await auth.register(input)).user;
    return true;
  } catch (err) {
    authError.value = err instanceof Error ? err.message : '注册失败，请重试';
    return false;
  }
}

/** 游客快速查看：2 小时试用会话，产物与资料保存在固定游客工作区，退出不销毁 */
export async function enterAsGuest(): Promise<boolean> {
  authError.value = '';
  authNotice.value = '';
  try {
    session.value = (await auth.guest(REGISTER_ROLE)).user;
    return true;
  } catch (err) {
    authError.value = err instanceof Error ? err.message : '游客入口打开失败，请重试';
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

/** 任意请求收到 401 时回到登录页：集中处理，避免每处各自弹窗 */
export function bindUnauthorized(): void {
  const target = globalThis as { addEventListener?: (type: string, cb: () => void) => void };
  target.addEventListener?.(UNAUTHORIZED_EVENT, () => {
    // 只有本来就有会话才提示「会话已过期」：首屏未登录时的 401 不该在登录页报红
    const hadSession = session.value !== null;
    session.value = null;
    if (hadSession) authError.value = '会话已过期，请重新登录';
  });
}