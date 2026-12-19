/**
 * 自定义专家团接口：查看、修改、新建、删除都落在「账号」维度的同一份 JSON 上。
 * 内置成员由 agent-runtime 的 SUBAGENTS 提供，这里只管用户自定义那部分；
 * 任务分派时（task-runner）按提交人读取，保存后下个任务即生效。
 */
import type { Runtime } from '../../../../agent-runtime/src/index.ts';
import { loadExperts, saveExperts, type ExpertSpec } from '../../../../agent-runtime/src/memory/experts.ts';
import type { Router } from '../http/router.ts';
import { readBody, sendJson } from '../http/respond.ts';

export function registerExpertRoutes(router: Router, runtime: Runtime): void {
  /** 只允许登录用户管理自己的专家；游客 404 */
  function list(userId: string | null): ExpertSpec[] {
    return userId ? loadExperts(runtime.stateRoot ?? runtime.workspaceRoot, userId) : [];
  }

  router.get('/api/v1/experts', (ctx) => {
    if (!ctx.identity) {
      sendJson(ctx.res, 401, { error: 'unauthorized', message: '请先登录' });
      return;
    }
    sendJson(ctx.res, 200, { experts: list(ctx.identity.userId) });
  });

  router.patch('/api/v1/experts', async (ctx) => {
    if (!ctx.identity) {
      sendJson(ctx.res, 401, { error: 'unauthorized', message: '请先登录' });
      return;
    }
    const body = await readBody(ctx.req);
    const raw = Array.isArray(body.experts) ? body.experts : [];
    const saved = saveExperts(runtime.stateRoot ?? runtime.workspaceRoot, ctx.identity.userId, raw);
    sendJson(ctx.res, 200, { experts: saved });
  });
}
