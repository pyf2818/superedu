/**
 * 生图模型的配置与探针：与对话模型分开成两条入口，避免「聊天能用」被当成「能出图」。
 * 规则同对话模型：密钥只上行不下行；探针只验证连通性，不产生真实出图费用。
 */
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { scopedOrReject } from '../http/identity.ts';
import type { ImageModelPref, ModelTestResult, UserPrefs } from '../../../../packages/sdk/src/index.ts';
import type { AuditStore } from '../audit/store.ts';
import {
  buildStatus, imageSecretKey, loadPrefs, pickImageProvider, pickImageSize, readSecrets, viewerOf, writeSecrets,
} from './settings-prefs.ts';
import { appendVersion } from './settings-history.ts';
import { checkProbeUrl } from './settings-url-guard.ts';

export interface ImageProbeInput {
  provider: ImageModelPref['provider'];
  baseUrl: string;
  model: string;
  key?: string;
}

/** 只打「只读端点」：OpenAI 兼容走 /models，ComfyUI 走 /system_stats，SD WebUI 走 /sdapi/v1/options */
export async function probeImageModel(input: ImageProbeInput): Promise<ModelTestResult> {
  const base = (input.baseUrl ?? '').replace(/\/+$/, '');
  if (!base) return { status: 'skipped', detail: '未填写生图接口地址（baseUrl），无法测试连通性。' };
  if (!input.key && input.provider !== 'comfyui' && input.provider !== 'sd-webui') {
    return { status: 'skipped', detail: '未保存生图密钥：本地部署可留空，云服务需先保存密钥再测试。' };
  }
  const path = input.provider === 'comfyui'
    ? '/system_stats'
    : input.provider === 'sd-webui'
      ? '/sdapi/v1/options'
      : '/models';
  const blocked = await checkProbeUrl(base + path);
  if (blocked) return { status: 'failed', detail: blocked };
  const started = Date.now();
  try {
    const res = await fetch(base + path, {
      method: 'GET',
      redirect: 'manual',
      headers: input.key ? { authorization: 'Bearer ' + input.key } : {},
      signal: AbortSignal.timeout(8000),
    });
    const latencyMs = Date.now() - started;
    if (res.status >= 300 && res.status < 400) return { status: 'failed', detail: '探针不允许重定向（HTTP ' + res.status + '）', latencyMs };
    if (!res.ok) return { status: 'failed', detail: 'HTTP ' + res.status, latencyMs };
    return { status: 'ok', detail: '连通性正常：' + path + ' 可访问（未产生出图费用）', latencyMs };
  } catch (err) {
    return { status: 'failed', detail: err instanceof Error ? err.message : String(err), latencyMs: Date.now() - started };
  }
}

/** 把 patch 里的生图字段收敛成合法值：不认识的值一律回落到当前值，不静默写入脏数据 */
export function mergeImagePatch(current: ImageModelPref, patch: Partial<ImageModelPref>): ImageModelPref {
  return {
    ...current,
    enabled: patch.enabled === undefined ? current.enabled : Boolean(patch.enabled),
    provider: patch.provider === undefined ? current.provider : pickImageProvider(String(patch.provider)),
    model: patch.model === undefined ? current.model : String(patch.model).slice(0, 120),
    baseUrl: patch.baseUrl === undefined ? current.baseUrl : String(patch.baseUrl).slice(0, 300),
    size: patch.size === undefined ? current.size : pickImageSize(String(patch.size)),
  };
}

export function registerImageSettingsRoutes(
  router: Router,
  workspaceRoot: string,
  audit: AuditStore,
  activeModelLabel: () => string,
  profileApplied: () => boolean,
): void {
  router.post('/api/v1/settings/image-key', async ({ req, res, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const viewer = viewerOf(scope.identity, res);
    if (!viewer) return;
    const secrets = readSecrets(workspaceRoot);
    const storageKey = imageSecretKey(viewer.userId);

    if (asString(body.action, 'set') === 'clear') {
      delete secrets[storageKey];
      writeSecrets(workspaceRoot, secrets);
      const prefs = loadPrefs(workspaceRoot, viewer.role, viewer.userId);
      appendVersion(workspaceRoot, viewer.userId, { action: 'key-clear', actor: viewer.userId, changed: ['image.hasKey'], prefs });
      audit.record({ actor: { id: viewer.userId, role: viewer.role, name: scope.identity.name }, action: 'settings.imageKey.clear', target: viewer.userId, outcome: 'ok' });
      sendJson(res, 200, { prefs, status: buildStatus(workspaceRoot, viewer.role, viewer.userId, activeModelLabel, profileApplied) });
      return;
    }

    const key = asString(body.apiKey).trim();
    if (key.length < 8) {
      sendJson(res, 400, { error: 'bad_key', message: '生图密钥长度不足 8 位，请检查是否复制完整' });
      return;
    }
    if (/\s/.test(key)) {
      sendJson(res, 400, { error: 'bad_key', message: '密钥中不应包含空格或换行' });
      return;
    }
    secrets[storageKey] = key;
    writeSecrets(workspaceRoot, secrets);
    const prefs: UserPrefs = loadPrefs(workspaceRoot, viewer.role, viewer.userId);
    appendVersion(workspaceRoot, viewer.userId, { action: 'key-set', actor: viewer.userId, changed: ['image.hasKey'], prefs });
    audit.record({
      actor: { id: viewer.userId, role: viewer.role, name: scope.identity.name },
      action: 'settings.imageKey.set', target: viewer.userId, outcome: 'ok',
      detail: { provider: prefs.image.provider, model: prefs.image.model },
    });
    sendJson(res, 200, { prefs, status: buildStatus(workspaceRoot, viewer.role, viewer.userId, activeModelLabel, profileApplied) });
  });

  router.post('/api/v1/settings/image-test', async ({ req, res, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const viewer = viewerOf(scope.identity, res);
    if (!viewer) return;
    const prefs = loadPrefs(workspaceRoot, viewer.role, viewer.userId);
    const probe: ImageProbeInput = {
      provider: body.provider ? pickImageProvider(String(body.provider)) : prefs.image.provider,
      baseUrl: asString(body.baseUrl, prefs.image.baseUrl),
      model: asString(body.model, prefs.image.model),
      key: readSecrets(workspaceRoot)[imageSecretKey(viewer.userId)],
    };
    const result = await probeImageModel(probe);
    audit.record({
      actor: { id: viewer.userId, role: viewer.role, name: scope.identity.name },
      action: 'settings.imageTest', target: probe.baseUrl, outcome: result.status === 'ok' ? 'ok' : 'error',
      detail: { provider: probe.provider, status: result.status },
    });
    sendJson(res, 200, { result });
  });
}