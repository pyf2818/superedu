/** 设置中心：外观 / 模型与算力 / 通知 / 隐私与数据；密钥只上行、不下行。
 * 偏好与密钥的读写与版本记录在 settings-prefs.ts / settings-history.ts，本文件只做路由与校验 */
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { scopedOrReject } from '../http/identity.ts';
import type { ModelPref, ModelTestResult, UserPrefs } from '../../../../packages/sdk/src/index.ts';
import type { AuditStore } from '../audit/store.ts';
import { buildStatus, loadPrefs, pickProvider, pickSandbox, pickSessionSize, pickStartPage, pickTheme, readSecrets, savePrefs, viewerOf, writeSecrets, type Role } from './settings-prefs.ts';
import { appendVersion, diffPrefs } from './settings-history.ts';
import { mergeImagePatch, registerImageSettingsRoutes } from './settings-image.ts';

/** 真测：配置不齐就明确 skipped，绝不假装连通；失败把原因原样带回 */
async function probeModel(model: ModelPref, key?: string): Promise<ModelTestResult> {
  if (!model.baseUrl) return { status: 'skipped', detail: '未填写接口地址（baseUrl），无法测试连通性。' };
  if (!key) return { status: 'skipped', detail: '未保存密钥：本机自建模型（如 Ollama）可留空；云服务需先保存密钥再测试。' };

  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(model.baseUrl.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ model: model.model || 'default', messages: [{ role: 'user', content: 'ping' }], max_tokens: 1, stream: false }),
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) return { status: 'failed', detail: 'HTTP ' + res.status + '：' + (await res.text()).slice(0, 200), latencyMs };
    await res.text();
    return { status: 'ok', detail: '连通性正常：模型返回了 1 token 探针结果。', latencyMs };
  } catch (err) {
    return { status: 'failed', detail: err instanceof Error ? err.message : String(err), latencyMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

export function registerSettingsRoutes(
  router: Router,
  workspaceRoot: string,
  activeModelLabel: () => string,
  profileApplied: () => boolean,
  audit: AuditStore,
): void {
  router.get('/api/v1/settings/prefs', ({ res, query, identity }) => {
    const scope = scopedOrReject(identity, res, { role: query.get('role') });
    if (!scope) return;
    const { role, userId } = viewerOf(scope.identity, res) ?? { role: 'teacher' as Role, userId: scope.ownerId };
    sendJson(res, 200, {
      prefs: loadPrefs(workspaceRoot, role, userId),
      status: buildStatus(workspaceRoot, role, userId, activeModelLabel, profileApplied),
    });
  });

  router.post('/api/v1/settings/prefs', async ({ req, res, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const { role, userId } = viewerOf(scope.identity, res) ?? { role: 'teacher' as Role, userId: scope.ownerId };
    const patch = (body.patch ?? {}) as Partial<UserPrefs>;
    if (patch.theme !== undefined && !['system', 'light', 'dark'].includes(String(patch.theme))) {
      sendJson(res, 400, { error: 'bad_theme', message: 'theme 只能是 system / light / dark' });
      return;
    }
    // locale 与工作台偏好同样在路由层校验：非法值直接 400，不静默改成默认值假装保存成功
    if (patch.locale !== undefined && !['zh-CN', 'en-US'].includes(String(patch.locale))) {
      sendJson(res, 400, { error: 'bad_locale', message: 'locale 只能是 zh-CN / en-US' });
      return;
    }
    const wb = patch.workbench ?? null;
    if (wb?.startPage !== undefined && !['home', 'teaching', 'office', 'competition'].includes(String(wb.startPage))) {
      sendJson(res, 400, { error: 'bad_start_page', message: 'startPage 只能是 home / teaching / office / competition' });
      return;
    }
    if (wb?.defaultSandbox !== undefined && !['read-only', 'workspace-write'].includes(String(wb.defaultSandbox))) {
      sendJson(res, 400, { error: 'bad_default_sandbox', message: 'defaultSandbox 只能是 read-only / workspace-write' });
      return;
    }
    const current = loadPrefs(workspaceRoot, role, userId);
    const next: UserPrefs = {
      ...current,
      theme: patch.theme ? pickTheme(String(patch.theme)) : current.theme,
      locale: patch.locale === undefined ? current.locale : patch.locale === 'en-US' ? 'en-US' : 'zh-CN',
      model: patch.model
        ? { ...current.model, ...patch.model, provider: pickProvider(String(patch.model.provider ?? current.model.provider)) }
        : current.model,
      // 生图模型与对话模型分开收敛：不认的值回落当前值，尺寸只认白名单格式
      image: patch.image ? mergeImagePatch(current.image, patch.image) : current.image,
      workbench: wb
        ? {
            startPage: pickStartPage(String(wb.startPage ?? current.workbench.startPage)),
            defaultSandbox: pickSandbox(String(wb.defaultSandbox ?? current.workbench.defaultSandbox)),
            sessionListSize: pickSessionSize(Number(wb.sessionListSize ?? current.workbench.sessionListSize)),
            compactSidebar: wb.compactSidebar === undefined ? current.workbench.compactSidebar : Boolean(wb.compactSidebar),
            autoOpenArtifact: wb.autoOpenArtifact === undefined ? current.workbench.autoOpenArtifact : Boolean(wb.autoOpenArtifact),
          }
        : current.workbench,
      notifications: { ...current.notifications, ...(patch.notifications ?? {}) },
      privacy: { ...current.privacy, ...(patch.privacy ?? {}) },
      updatedAt: new Date().toISOString(),
    };
    savePrefs(workspaceRoot, role, next, userId);
    appendVersion(workspaceRoot, userId, {
      action: 'save',
      actor: userId,
      changed: diffPrefs(current, next),
      prefs: next,
    });
    audit.record({
      actor: { id: userId, role, name: scope.identity.name },
      action: 'settings.prefs.update',
      target: userId,
      outcome: 'ok',
      detail: { theme: next.theme, locale: next.locale, workbench: next.workbench, model: { provider: next.model.provider, model: next.model.model, kind: next.model.kind } },
    });
    sendJson(res, 200, {
      prefs: loadPrefs(workspaceRoot, role, userId),
      status: buildStatus(workspaceRoot, role, userId, activeModelLabel, profileApplied),
    });
  });

  router.post('/api/v1/settings/model-key', async ({ req, res, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const viewer = viewerOf(scope.identity, res);
    const role = viewer?.role ?? 'teacher';
    const secrets = readSecrets(workspaceRoot);
    const userId = viewer?.userId ?? scope.ownerId;

    if (asString(body.action, 'set') === 'clear') {
      delete secrets[userId];
      writeSecrets(workspaceRoot, secrets);
      appendVersion(workspaceRoot, userId, {
        action: 'key-clear', actor: userId, changed: ['model.hasKey'], prefs: loadPrefs(workspaceRoot, role, userId),
      });
      audit.record({ actor: { id: userId, role, name: scope.identity.name }, action: 'settings.modelKey.clear', target: userId, outcome: 'ok' });
      sendJson(res, 200, {
        model: loadPrefs(workspaceRoot, role, userId).model,
        status: buildStatus(workspaceRoot, role, userId, activeModelLabel, profileApplied),
      });
      return;
    }

    const key = asString(body.apiKey).trim();
    if (key.length < 8) {
      sendJson(res, 400, { error: 'bad_key', message: '密钥长度不足 8 位，请检查是否复制完整' });
      return;
    }
    if (/\s/.test(key)) {
      sendJson(res, 400, { error: 'bad_key', message: '密钥中不应包含空格或换行' });
      return;
    }
    secrets[userId] = key;
    writeSecrets(workspaceRoot, secrets);
    // 版本记录只留「是否已有密钥」，密钥明文永不进历史（回滚也不会把密钥带回来）
    appendVersion(workspaceRoot, userId, {
      action: 'key-set', actor: userId, changed: ['model.hasKey'], prefs: loadPrefs(workspaceRoot, role, userId),
    });
    sendJson(res, 200, {
      model: loadPrefs(workspaceRoot, role, userId).model,
      status: buildStatus(workspaceRoot, role, userId, activeModelLabel, profileApplied),
    });
  });

  router.post('/api/v1/settings/model-test', async ({ req, res, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const viewer = viewerOf(scope.identity, res);
    const role = viewer?.role ?? 'teacher';
    const userId = viewer?.userId ?? scope.ownerId;
    const prefs = loadPrefs(workspaceRoot, role, userId);
    // 支持“先测后存”：请求体里带了配置就用请求体，缺省回落到已保存偏好
    const probe: ModelPref = {
      ...prefs.model,
      provider: body.provider ? pickProvider(String(body.provider)) : prefs.model.provider,
      model: asString(body.model, prefs.model.model),
      baseUrl: asString(body.baseUrl, prefs.model.baseUrl),
      kind: asString(body.kind) === 'local' ? 'local' : prefs.model.kind,
    };
    const savedKey = readSecrets(workspaceRoot)[userId];
    // 本机模型（Ollama 等）不校验 Authorization，允许无密钥探测；云服务无密钥则如实 skipped
    const effectiveKey = savedKey ?? (probe.provider === 'ollama' ? 'ollama-local' : undefined);
    const result = await probeModel(probe, effectiveKey);
    sendJson(res, 200, { result });
  });

  // 生图模型：配置与探针独立成一组入口（settings-image.ts）
  registerImageSettingsRoutes(router, workspaceRoot, audit, activeModelLabel, profileApplied);
}
