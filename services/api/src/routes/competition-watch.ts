/** 赛事定时巡检路由：查看给教师/管理/审计，改配置只给管理，手动触发给教师与管理 */
import type { Router } from '../http/router.ts';
import { readBody, sendJson } from '../http/respond.ts';
import { readState } from '../../../../agent-runtime/src/tools/competition/store.ts';
import { readWatch, updateWatch, type WatchController } from '../competition/watch.ts';
import type { UserRole } from '../../../../packages/sdk/src/index.ts';

const READERS: UserRole[] = ['teacher', 'org_admin', 'auditor'];
const WRITERS: UserRole[] = ['teacher', 'org_admin'];

export function registerCompetitionWatchRoutes(router: Router, workspaceRoot: string, watch: WatchController): void {
  router.get('/api/v1/competition/watch', ({ res }) => {
    const state = readState(workspaceRoot);
    sendJson(res, 200, {
      config: readWatch(workspaceRoot),
      failedSources: state.sources
        .filter((s) => s.lastStatus === 'failed')
        .map((s) => ({ id: s.id, name: s.name, lastError: s.lastError ?? null, lastRunAt: s.lastRunAt ?? null })),
      totalSources: state.sources.length,
    });
  }, { roles: READERS });

  router.patch('/api/v1/competition/watch', async ({ req, res }) => {
    let body: Record<string, unknown> = {};
    try { body = await readBody(req); } catch { body = {}; }
    const config = updateWatch(workspaceRoot, {
      ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
      ...(typeof body.intervalHours === 'number' ? { intervalHours: body.intervalHours } : {}),
      ...(typeof body.withFiles === 'boolean' ? { withFiles: body.withFiles } : {}),
    });
    watch.restart();
    sendJson(res, 200, { config });
  }, { roles: ['org_admin'] });

  router.post('/api/v1/competition/watch/run', async ({ res }) => {
    const result = await watch.trigger();
    sendJson(res, 200, { result });
  }, { roles: WRITERS });
}
