/** 广场身份投影与角色边界：路由只声明「谁能看」，具体身份一律来自会话 */
import type { ServerResponse } from 'node:http';
import { sendJson } from '../http/respond.ts';
import { sideOf } from '../http/identity.ts';
import type { Identity } from '../auth/service.ts';
import type { PlazaAuthor } from '../../../../packages/sdk/src/index.ts';
import type { PlazaViewer } from './plaza-store.ts';

/** 广场里的「我」：id/name 来自会话，role 收敛为 teacher/student 两态 */
export function viewerOf(identity: Identity | null, res: ServerResponse): PlazaViewer | null {
  if (!identity) {
    sendJson(res, 401, { error: 'unauthenticated', message: '会话缺失或已过期，请重新登录' });
    return null;
  }
  const role = sideOf(identity.role);
  return {
    id: identity.userId,
    name: identity.name,
    role,
    subLabel: (role === 'student' ? '学生 · ' : '教师 · ') + (identity.orgName || '校内'),
  };
}

export function authorOf(viewer: PlazaViewer): PlazaAuthor {
  return { id: viewer.id, name: viewer.name, role: viewer.role, subLabel: viewer.subLabel };
}