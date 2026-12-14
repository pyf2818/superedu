/**
 * 只读账号的统一收口：游客/访客能登录、能浏览、能检索，但任何写操作都在这里被拒。
 * 单独成文件的原因：这条规则要跟「身份解析」「角色校验」并列在同一个入口，
 * 而不是散在每个路由里各自判断（漏一处就等于没做）。
 */
import type { ServerResponse } from 'node:http';

import type { Identity } from '../auth/service.ts';
import { sendJson } from './respond.ts';

/** 只读账号也必须能做的自身会话操作：不放行这两条，游客连退出登录都会被自己拦住 */
const ALLOWED_FOR_READONLY = new Set(['/api/v1/auth/logout', '/api/v1/auth/logout-all']);

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** 返回 true 表示「已拒绝并写好响应」，调用方直接 return */
export function rejectIfReadOnly(
  res: ServerResponse,
  identity: Identity,
  method: string,
  pathname: string,
): boolean {
  if (!identity.readOnly) return false;
  if (READ_METHODS.has(method)) return false;
  if (ALLOWED_FOR_READONLY.has(pathname)) return false;
  sendJson(res, 403, {
    error: 'read_only_account',
    message: '当前为只读演示账号，不能执行写入操作；需要完整操作请用教师账号登录',
    account: identity.account,
  });
  return true;
}