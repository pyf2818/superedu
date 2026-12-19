/**
 * 自助注册的口径与校验：规则集中在这里，路由与测试都引用同一份，避免「前端提示一套、后端另一套」。
 * 本机试点默认开放注册；用 SUPEREDU_AUTH_REGISTER=off 可一键关闭（部署前必做）。
 */
import type { UserRole } from '../../../../packages/sdk/src/index.ts';
import { defaultUserProfile, type UserProfile } from '../../../../packages/sdk/src/index.ts';

export function cleanUserProfile(raw: unknown): UserProfile {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const text = (key: keyof UserProfile, max: number): string => String(input[key] ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  return { courses: text('courses', 500), fields: text('fields', 300), interests: text('interests', 300), goals: text('goals', 300), bio: text('bio', 1000) };
}

export function registrationProfile(raw: unknown): { enabled: true } & UserProfile {
  return { ...defaultUserProfile(), ...cleanUserProfile(raw), enabled: true };
}

/** 自助注册只允许这两个角色：管理与审计必须由组织目录侧开通，不能让注册页自己封官 */
export const REGISTERABLE_ROLES: UserRole[] = ['teacher', 'student'];

/** 账号：小写字母开头，4–32 位，只允许小写字母/数字/点/下划线/短横线 */
export const ACCOUNT_RE = /^[a-z][a-z0-9._-]{3,31}$/;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 64;

export interface RegisterInput {
  account: string;
  password: string;
  name: string;
  role: string;
  profile?: unknown;
}

export type RegisterValidation =
  | { ok: true; account: string; password: string; name: string; role: UserRole }
  | { ok: false; error: string; message: string };

/** 注册是否开放：只有显式 off/false/0 才关，其余（含未配置）视为开放，方便本机直接验证 */
export function registerEnabled(env: Record<string, string | undefined>): boolean {
  const flag = (env.SUPEREDU_AUTH_REGISTER ?? '').trim().toLowerCase();
  return !(flag === 'off' || flag === 'false' || flag === '0');
}

export function validateRegistration(input: RegisterInput): RegisterValidation {
  const account = input.account.trim().toLowerCase();
  const name = input.name.trim();
  const password = input.password;
  const role = input.role.trim();

  if (!ACCOUNT_RE.test(account)) {
    return {
      ok: false,
      error: 'bad_account',
      message: '账号需以小写字母开头，4–32 位，只能用小写字母、数字、点、下划线或短横线',
    };
  }
  if (name.length < 2 || name.length > 20) {
    return { ok: false, error: 'bad_name', message: '姓名需 2–20 个字符' };
  }
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
    return { ok: false, error: 'bad_password', message: '口令需 ' + PASSWORD_MIN + '–' + PASSWORD_MAX + ' 位' };
  }
  if (!/[a-z]/i.test(password) || !/\d/.test(password)) {
    return { ok: false, error: 'weak_password', message: '口令需同时包含字母与数字' };
  }
  if (password.toLowerCase() === account) {
    return { ok: false, error: 'weak_password', message: '口令不能与账号相同' };
  }
  if (!REGISTERABLE_ROLES.includes(role as UserRole)) {
    return { ok: false, error: 'bad_role', message: '自助注册只能选择教师或学生角色' };
  }
  return { ok: true, account, password, name, role: role as UserRole };
}

/** 注册归属：自助注册不落在任何班级/专业下，只挂学院，避免凭空获得班级数据面的可见性 */
export function orgForRole(role: UserRole): { orgId: string; orgName: string } {
  return role === 'student'
    ? { orgId: 'ou-college-01', orgName: '信息工程学院 · 学生（自助注册）' }
    : { orgId: 'ou-college-01', orgName: '信息工程学院 · 教师（自助注册）' };
}

/** 单 IP 注册节流：本机试点也防手滑刷库，超限直接 429（进程内计数，重启即清零） */
export function createRegisterLimiter(limit = 10, windowMs = 60 * 60 * 1000) {
  const hits = new Map<string, number[]>();
  return {
    hit(key: string, now = Date.now()): { allowed: boolean; retryAfter: number } {
      const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (list.length >= limit) {
        const retryAfter = Math.max(1, Math.ceil((windowMs - (now - (list[0] ?? now))) / 1000));
        hits.set(key, list);
        return { allowed: false, retryAfter };
      }
      list.push(now);
      hits.set(key, list);
      return { allowed: true, retryAfter: 0 };
    },
  };
}