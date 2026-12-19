/** 设置中心：外观 / 模型与算力 / 通知 / 隐私与数据；密钥只上行、不下行。
 * 偏好与密钥的读写与版本记录在 settings-prefs.ts / settings-history.ts，本文件只做路由与校验 */
import type { Router } from '../http/router.ts';
import type { Runtime } from '../../../../agent-runtime/src/index.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { scopedOrReject } from '../http/identity.ts';
import type { ModelPref, UserPrefs } from '../../../../packages/sdk/src/index.ts';
import type { AuditStore } from '../audit/store.ts';
import { buildStatus, loadPrefs, pickProvider, pickSandbox, pickSessionSize, pickStartPage, pickTheme, readSecrets, savePrefs, viewerOf, writeSecrets, type Role } from './settings-prefs.ts';
import { appendVersion, diffPrefs } from './settings-history.ts';
import { mergeImagePatch, registerImageSettingsRoutes } from './settings-image.ts';
import { isAllowedWallpaperUrl, mergeAppearance } from './settings-appearance.ts';
import { mergeRouting } from './settings-routing.ts';
import { probeModel } from './settings-probe.ts';
import { registerRouteTestRoutes } from './settings-routing-routes.ts';
import { registerSettingsDiagnoseRoutes } from './settings-diagnose.ts';

export function registerSettingsRoutes(
  router: Router,
  workspaceRoot: string,
  activeModelLabel: () => string,
  profileApplied: () => boolean,
  audit: AuditStore,
  runtime?: Runtime,
  env?: Record<string, string | undefined>,
): void {
  router.get('/api/v1/settings/prefs', ({ res, query, identity }) => {
    const scope = scopedOrReject(identity, res, { role: query.get('role') });
    if (!scope) return;
    const { role, userId } = viewerOf(scope.identity, res) ?? { role: 'teacher' as Role, userId: scope.ownerId };
    const prefs = loadPrefs(workspaceRoot, role, userId);
    sendJson(res, 200, {
      prefs,
      status: buildStatus(workspaceRoot, role, userId, activeModelLabel, profileApplied, prefs),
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
    // 自定义壁纸只收白名单内的地址：非法地址直接 400，不静默丢弃
    const wallpaper = patch.appearance?.wallpaper;
    if (wallpaper?.url !== undefined && wallpaper.url.trim() && !isAllowedWallpaperUrl(String(wallpaper.url))) {
      sendJson(res, 400, { error: 'bad_wallpaper', message: '壁纸只支持 http/https 图片地址或 base64 data:image（≤300KB）' });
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
      profile: {
        ...current.profile,
        ...(patch.profile ?? {}),
        enabled: patch.profile?.enabled === undefined ? current.profile.enabled : patch.profile.enabled !== false,
        courses: String(patch.profile?.courses ?? current.profile.courses).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500),
        fields: String(patch.profile?.fields ?? current.profile.fields).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 300),
        interests: String(patch.profile?.interests ?? current.profile.interests).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 300),
        goals: String(patch.profile?.goals ?? current.profile.goals).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 300),
        bio: String(patch.profile?.bio ?? current.profile.bio).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 1000),
      },
      // 外观与能力位路由：壁纸走白名单合并，路由按能力位逐个收敛
      appearance: mergeAppearance(current.appearance, patch.appearance),
      routing: mergeRouting(current.routing, patch.routing),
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
    const finalPrefs = loadPrefs(workspaceRoot, role, userId);
    sendJson(res, 200, {
      prefs: finalPrefs,
      status: buildStatus(workspaceRoot, role, userId, activeModelLabel, profileApplied, finalPrefs),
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
      const current = loadPrefs(workspaceRoot, role, userId);
      sendJson(res, 200, {
        model: current.model,
        status: buildStatus(workspaceRoot, role, userId, activeModelLabel, profileApplied, current),
      });
      return;
    }

    const key = asString(body.apiKey);
    if (!key) {
      sendJson(res, 400, { error: 'bad_key', message: '密钥不能为空' });
      return;
    }
    secrets[userId] = key;
    writeSecrets(workspaceRoot, secrets);
    // 版本记录只留「是否已有密钥」，密钥明文永不进历史（回滚也不会把密钥带回来）
    appendVersion(workspaceRoot, userId, {
      action: 'key-set', actor: userId, changed: ['model.hasKey'], prefs: loadPrefs(workspaceRoot, role, userId),
    });
    const current = loadPrefs(workspaceRoot, role, userId);
    sendJson(res, 200, {
      model: current.model,
      status: buildStatus(workspaceRoot, role, userId, activeModelLabel, profileApplied, current),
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

  // 能力位路由探针：探的是「这个能力位实际会走的那个模型」，不是主模型
  registerRouteTestRoutes(router, workspaceRoot, audit);

  // 系统自检：只读诊断，跟着设置一起注册，省得再往 app.ts 里加一条
  if (runtime) registerSettingsDiagnoseRoutes(router, runtime, workspaceRoot, env ?? process.env);
}
