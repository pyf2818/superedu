/** 元信息路由：健康检查、工具清单、模型清单（前端设置页直接消费） */
import type { Router } from '../http/router.ts';
import { sendJson } from '../http/respond.ts';
import type { Runtime } from '../../../../agent-runtime/src/index.ts';
import type { KnowledgeService } from '../kb/service.ts';

export function registerMetaRoutes(router: Router, runtime: Runtime, kb: KnowledgeService): void {
  router.get('/api/v1/health', ({ res }) => {
    sendJson(res, 200, {
      ok: true,
      uptimeSeconds: Math.round(process.uptime()),
      workspace: runtime.workspaceRoot,
      model: runtime.modelLabel(),
      kb: kb.stats(),
    });
  }, { public: true });

  router.get('/api/v1/tools', ({ res }) => {
    sendJson(res, 200, { items: runtime.tools() });
  });

  router.get('/api/v1/models', ({ res }) => {
    sendJson(res, 200, { active: runtime.modelLabel(), items: runtime.models() });
  });

  router.get('/api/v1/routes', ({ res }) => {
    sendJson(res, 200, { items: router.routes() });
  });
}
