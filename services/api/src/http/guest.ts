/**
 * 游客试用的写入口径：默认拒绝落库，只放行「试用沙箱内写入」的三类动作。
 * 为什么用白名单而不是黑名单：新增一个写接口时，黑名单会默默给游客开口子；
 * 白名单下新接口默认对游客关闭，多一处业务就要显式加一行——错在这里比错在数据里便宜。
 */
import type { ServerResponse } from 'node:http';

import type { Identity } from '../auth/service.ts';
import { sendJson } from './respond.ts';

/** 试用沙箱内可写：Agent 任务、产物导出、表格上传、自身会话（登出） */
const TRIAL_WRITE_PREFIXES = ['/api/v1/tasks', '/api/v1/artifacts', '/api/v1/inputs', '/api/v1/auth', '/api/v1/sessions'];

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function rejectIfGuestPersist(
  res: ServerResponse,
  identity: Identity,
  method: string,
  pathname: string,
): boolean {
  if (!identity.guest) return false;
  if (READ_METHODS.has(method)) return false;
  const inTrial = TRIAL_WRITE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix + '/'));
  if (inTrial) return false;
  sendJson(res, 409, {
    error: 'guest_trial',
    message: '游客试用不落库：这一步会写入正式数据。可以试用 Agent 任务与产物；需要保存到题库/广场/知识库请先登录正式账号。',
    path: pathname,
    trialId: identity.trialId,
  });
  return true;
}