/**
 * 演示账号只读接口：默认关闭。
 *
 * 背景：前端包（dist/assets/*.js）里不能带明文口令——那是公开可下载的，等于把教师/管理员口令公开。
 * 因此前端只留账号名，需要展示演示口令时由这个接口在试点开关打开后下发。
 *
 * 口径：
 *  - 开关默认关（SUPEREDU_DEMO_ACCOUNTS 未配置即 off）：接口返回空数组，前端只显示账号名；
 *  - 口令不在源码里：只有部署环境显式注入 SUPEREDU_DEMO_PASSWORD 时才会随清单下发；
 *  - 冒烟专用账号不对外；管理端只拿管理/审计两类，师生各拿各的。
 */
import type { Router } from '../http/router.ts';
import { sendJson } from '../http/respond.ts';
import { SEED_USERS } from '../auth/users.ts';
import type { UserRole } from '../../../../packages/sdk/src/index.ts';

export type DemoAccountScope = 'teacher' | 'student' | 'staff';

const SCOPE_ROLES: Record<DemoAccountScope, UserRole[]> = {
  teacher: ['teacher'],
  student: ['student'],
  staff: ['org_admin', 'auditor'],
};

/** 冒烟脚本专用账号：不对外暴露 */
const HIDDEN_ACCOUNTS = new Set(['smoke.student']);

/** 演示账号是否开放：只有显式 on/true/1 才开，其余（含未配置）一律关闭 */
export function demoAccountsEnabled(env: Record<string, string | undefined>): boolean {
  const flag = (env.SUPEREDU_DEMO_ACCOUNTS ?? '').trim().toLowerCase();
  return flag === 'on' || flag === 'true' || flag === '1';
}

export interface AuthDemoRouteOptions {
  env?: Record<string, string | undefined>;
}

export function registerAuthDemoRoutes(router: Router, opts: AuthDemoRouteOptions = {}): void {
  const env = opts.env ?? {};
  const enabled = demoAccountsEnabled(env);
  // 口令只从部署环境来：源码与仓库里都不保存明文
  const password = (env.SUPEREDU_DEMO_PASSWORD ?? '').trim();

  router.get('/api/v1/auth/demo-accounts', ({ res, query }) => {
    if (!enabled) {
      sendJson(res, 200, {
        items: [],
        enabled: false,
        note: '演示账号未开放：登录页只显示账号名，口令由试点负责人线下发放',
      });
      return;
    }
    const raw = (query.get('scope') ?? '').trim().toLowerCase();
    const scope: DemoAccountScope = raw === 'student' || raw === 'staff' ? raw : 'teacher';
    const roles = SCOPE_ROLES[scope];
    const items = SEED_USERS
      .filter((user) => roles.includes(user.role) && !HIDDEN_ACCOUNTS.has(user.account))
      .map((user) => ({
        account: user.account,
        label: user.name + ' · ' + user.orgName,
        ...(password ? { password } : {}),
      }));
    sendJson(res, 200, { items, enabled: true, scope });
  }, { public: true });
}
