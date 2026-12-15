/**
 * 能力位路由的连通性探针：探的是「这个能力位实际会走的那个模型」。
 * 单独成文件的原因：路由的存取在 settings-routing.ts，这里只管接口与审计。
 */
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { scopedOrReject } from '../http/identity.ts';
import { CAPABILITIES, type ModelCapability, type ModelPref } from '../../../../packages/sdk/src/index.ts';
import type { AuditStore } from '../audit/store.ts';
import { loadPrefs, readSecrets, viewerOf } from './settings-prefs.ts';
import { routeReady } from './settings-routing.ts';
import { probeModel } from './settings-probe.ts';

export function registerRouteTestRoutes(router: Router, workspaceRoot: string, audit: AuditStore): void {
  router.post('/api/v1/settings/route-test', async ({ req, res, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const viewer = viewerOf(scope.identity, res);
    if (!viewer) return;
    const capability = asString(body.capability);
    if (!CAPABILITIES.includes(capability as ModelCapability)) {
      sendJson(res, 400, { error: 'bad_capability', message: 'capability 只能是 ' + CAPABILITIES.join(' / ') });
      return;
    }
    const prefs = loadPrefs(workspaceRoot, viewer.role, viewer.userId);
    const route = prefs.routing[capability as ModelCapability];
    const savedKey = readSecrets(workspaceRoot)[viewer.userId];
    const useRoute = routeReady(route);
    const probe: ModelPref = useRoute
      ? { provider: 'custom', model: route.model, baseUrl: route.baseUrl, kind: route.kind, hasKey: false }
      : { ...prefs.model };
    // 本机模型不需要密钥；云端无密钥就如实说 skipped，不假装连通过
    const effectiveKey = savedKey ?? (probe.kind === 'local' ? 'local-no-key' : undefined);
    const result = await probeModel(probe, effectiveKey);
    audit.record({
      actor: { id: viewer.userId, role: viewer.role, name: scope.identity.name },
      action: 'settings.routeTest', target: capability, outcome: result.status === 'ok' ? 'ok' : 'error',
      detail: { capability, routed: useRoute, status: result.status },
    });
    sendJson(res, 200, {
      result,
      capability,
      target: useRoute ? route.model : (prefs.model.model || '（未配置模型名）'),
      routed: useRoute,
      note: useRoute
        ? '探测的是该能力位的专属模型。'
        : '该能力位当前跟随主模型，探测的是主模型。',
    });
  });
}
