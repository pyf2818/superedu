/**
 * 工作空间路由：浏览本机目录、绑定/解绑工作区。
 * 测试阶段不区分游客与正式账号：是否可浏览只由路径白名单决定（越界仍 403）。
 */
import type { Router } from '../http/router.ts';
import type { Identity } from '../auth/service.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';
import { browseDir, browseRoots, defaultStart, listRoots } from '../workspace/browse.ts';
import type { WorkspaceService } from '../workspace/service.ts';

function requireWriter(identity: Identity | null, res: Parameters<typeof sendJson>[0]): identity is Identity {
  if (!identity) {
    sendJson(res, 401, { error: 'unauthorized', message: '请先登录' });
    return false;
  }
  if (identity.guest) {
    sendJson(res, 403, { error: 'guest_readonly', message: '游客试用不能指向或浏览本机目录' });
    return false;
  }
  if (identity.readOnly) {
    sendJson(res, 403, { error: 'readonly', message: '只读账号不能改工作空间' });
    return false;
  }
  return true;
}

export function registerWorkspaceRoutes(router: Router, workspace: WorkspaceService, audit: AuditStore): void {
  router.get('/api/v1/workspace/current', ({ res, identity }) => {
    if (!identity) {
      sendJson(res, 401, { error: 'unauthorized', message: '请先登录' });
      return;
    }
    sendJson(res, 200, workspace.view(identity.userId));
  });

  // 浏览：不传 path 就先落在用户主目录，roots 一并返回，界面不用自己猜盘符
  router.get('/api/v1/workspace/browse', ({ res, query, identity }) => {
    if (!identity) {
      sendJson(res, 401, { error: 'unauthorized', message: '请先登录' });
      return;
    }
    if (identity.guest) {
      sendJson(res, 403, { error: 'guest_readonly', message: '游客试用不能浏览本机目录' });
      return;
    }
    const asked = query.get('path') ?? '';
    // 浏览限定在「用户主目录 + 已绑定工作区 + 默认工作区 + 配置根目录」集合内，越界返回 403 而不是列出内容
    const view = workspace.view(identity.userId);
    const listing = browseDir(asked || defaultStart(), browseRoots([view.bound ? view.path : null, view.defaultPath]));
    if (listing.outOfScope) {
      sendJson(res, 403, { error: 'out_of_scope', message: listing.error });
      return;
    }
    sendJson(res, 200, listing);
  });

  router.get('/api/v1/workspace/roots', ({ res, identity }) => {
    if (!identity) {
      sendJson(res, 401, { error: 'unauthorized', message: '请先登录' });
      return;
    }
    sendJson(res, 200, { roots: listRoots() });
  });

  router.post('/api/v1/workspace/bind', async ({ req, res, identity }) => {
    if (!requireWriter(identity, res)) return;
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const outcome = workspace.bind(identity.userId, asString(body.path));
    if (!outcome.ok) {
      audit.record({
        actor: { id: identity.userId, role: identity.role, name: identity.name },
        action: 'workspace.bind',
        target: asString(body.path).slice(0, 200),
        outcome: 'denied',
        detail: { code: outcome.code, message: outcome.message },
      });
      sendJson(res, 400, { error: outcome.code, message: outcome.message });
      return;
    }
    audit.record({
      actor: { id: identity.userId, role: identity.role, name: identity.name },
      action: 'workspace.bind',
      target: outcome.view.path,
      outcome: 'ok',
      detail: { bound: true },
    });
    sendJson(res, 200, outcome.view);
  });

  router.post('/api/v1/workspace/unbind', ({ res, identity }) => {
    if (!requireWriter(identity, res)) return;
    const view = workspace.unbind(identity.userId);
    audit.record({
      actor: { id: identity.userId, role: identity.role, name: identity.name },
      action: 'workspace.unbind',
      target: view.defaultPath,
      outcome: 'ok',
      detail: { bound: false },
    });
    sendJson(res, 200, view);
  });
}