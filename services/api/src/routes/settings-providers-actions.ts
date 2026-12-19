/** 供应商动作：刷新清单 / 连通测试 / 设为主模型（写偏好 + 写启动档案，重启后真生效） */
import type { RouteContext, Router } from '../http/router.ts';
import type { AuditStore } from '../audit/store.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { scopedOrReject } from '../http/identity.ts';
import { loadPrefs, readSecrets, savePrefs, viewerOf, writeSecrets } from './settings-prefs.ts';
import { writeSavedMainProfile } from '../model-profile.ts';
import {
  pickProviderOf, probeProvider, providerKeyOf, providerSecretKey, providerView, pullModels,
  readProviders, requestBase, writeProviders,
  type ProviderRecord,
} from './settings-providers-store.ts';

function me(ctx: RouteContext) {
  const scope = scopedOrReject(ctx.identity, ctx.res);
  if (!scope) return null;
  return viewerOf(scope.identity, ctx.res);
}

function findOf(ctx: RouteContext, items: ProviderRecord[]): ProviderRecord | undefined {
  return items.find((i) => i.id === (ctx.params.id ?? ''));
}

export function registerProviderActionRoutes(router: Router, workspaceRoot: string, audit: AuditStore): void {
  /** 刷新清单：保留用户对已存在模型的开关选择，新模型默认启用 */
  router.post('/api/v1/settings/providers/:id/pull', async (ctx) => {
    const viewer = me(ctx);
    if (!viewer) return;
    const items = readProviders(workspaceRoot, viewer.userId);
    const record = findOf(ctx, items);
    if (!record) {
      sendJson(ctx.res, 404, { error: 'not_found', message: '供应商不存在' });
      return;
    }
    const key = providerKeyOf(workspaceRoot, viewer.userId, record.id);
    const pulled = await pullModels(record.baseUrl, record.kind, key);
    const now = new Date().toISOString();
    if (pulled.ok) {
      const previous = new Map(record.models.map((m) => [m.id, m]));
      // 刷新清单不该抹掉用户标好的能力位：同名模型沿用上次的启用状态与分类
      record.models = pulled.models.map((m) => ({
        ...m,
        enabled: previous.get(m.id)?.enabled ?? true,
        capability: previous.get(m.id)?.capability ?? 'chat',
      }));
      record.lastPullAt = now;
      record.status = { state: 'ok', detail: '已拉取到 ' + record.models.length + ' 个模型', at: now };
    } else {
      record.status = { state: 'failed', detail: pulled.message, latencyMs: pulled.latencyMs, at: now };
    }
    writeProviders(workspaceRoot, viewer.userId, items);
    sendJson(ctx.res, 200, {
      item: providerView(record, workspaceRoot, viewer.userId),
      pullError: pulled.ok ? null : pulled.message,
    });
  });

  /**
   * 逐个模型探针：用户要的是「点一下就知道哪些模型能用」，
   * 所以并发跑（4 路），单模型 8 秒超时，先出结果先显示。
   */
  async function probeModel(
    record: ProviderRecord,
    model: { id: string },
    key: string,
  ): Promise<{ model: string; ok: boolean; latencyMs: number; message: string }> {
    const started = Date.now();
    const base = requestBase(record.baseUrl.replace(/\/+$/, ''));
    try {
      const res = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(key ? { authorization: 'Bearer ' + key } : {}),
        },
        body: JSON.stringify({
          model: model.id,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 1,
          stream: false,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const latencyMs = Date.now() - started;
      if (res.ok) return { model: model.id, ok: true, latencyMs, message: '可用' };
      const text = await res.text().catch(() => '');
      return { model: model.id, ok: false, latencyMs, message: 'HTTP ' + res.status + ' ' + text.slice(0, 120) };
    } catch (err) {
      return {
        model: model.id,
        ok: false,
        latencyMs: Date.now() - started,
        message: (err as Error).message.slice(0, 140),
      };
    }
  }

  /** 测试全部模型：一次点完，返回每个模型的结果，并把供应商状态汇总写回 */
  router.post('/api/v1/settings/providers/:id/test-all', async (ctx) => {
    const viewer = me(ctx);
    if (!viewer) return;
    const items = readProviders(workspaceRoot, viewer.userId);
    const record = findOf(ctx, items);
    if (!record) {
      sendJson(ctx.res, 404, { error: 'not_found', message: '供应商不存在' });
      return;
    }
    const key = providerKeyOf(workspaceRoot, viewer.userId, record.id);
    const targets = record.models.filter((m) => m.enabled !== false);
    if (!targets.length) {
      sendJson(ctx.res, 200, { results: [], okCount: 0, total: 0 });
      return;
    }
    const results: Array<{ model: string; ok: boolean; latencyMs: number; message: string }> = new Array(targets.length);
    let cursor = 0;
    const worker = async (): Promise<void> => {
      while (cursor < targets.length) {
        const index = cursor;
        cursor += 1;
        const target = targets[index];
        if (!target) continue;
        results[index] = await probeModel(record, target, key);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, targets.length) }, worker));
    const okCount = results.filter((r) => r.ok).length;
    const now = new Date().toISOString();
    record.status = {
      state: okCount > 0 ? 'ok' : 'failed',
      detail: okCount + '/' + results.length + ' 个模型可用',
      latencyMs: Math.min(...results.map((r) => r.latencyMs)),
      at: now,
    };
    writeProviders(workspaceRoot, viewer.userId, items);
    audit.record({
      actor: { id: viewer.userId, role: viewer.role, name: '设置' },
      action: 'settings.providers.test-all',
      target: record.id,
      outcome: okCount > 0 ? 'ok' : 'error',
      detail: { total: results.length, ok: okCount },
    });
    sendJson(ctx.res, 200, { results, okCount, total: results.length, item: providerView(record, workspaceRoot, viewer.userId) });
  });

  router.post('/api/v1/settings/providers/:id/test', async (ctx) => {
    const viewer = me(ctx);
    if (!viewer) return;
    const items = readProviders(workspaceRoot, viewer.userId);
    const record = findOf(ctx, items);
    if (!record) {
      sendJson(ctx.res, 404, { error: 'not_found', message: '供应商不存在' });
      return;
    }
    const key = providerKeyOf(workspaceRoot, viewer.userId, record.id);
    record.status = await probeProvider(record, key);
    writeProviders(workspaceRoot, viewer.userId, items);
    audit.record({
      actor: { id: viewer.userId, role: viewer.role, name: '设置' },
      action: 'settings.providers.test',
      target: record.id,
      outcome: record.status.state === 'ok' ? 'ok' : 'error',
      detail: { state: record.status.state, detail: record.status.detail.slice(0, 200) },
    });
    sendJson(ctx.res, 200, { item: providerView(record, workspaceRoot, viewer.userId) });
  });

  /** 设为当前主模型：写偏好 + 主密钥 + 启动档案；运行时装配在启动阶段完成，所以界面提示需重启 */
  router.post('/api/v1/settings/providers/:id/activate', async (ctx) => {
    const viewer = me(ctx);
    if (!viewer) return;
    const body = await readBody(ctx.req);
    const items = readProviders(workspaceRoot, viewer.userId);
    const record = findOf(ctx, items);
    if (!record) {
      sendJson(ctx.res, 404, { error: 'not_found', message: '供应商不存在' });
      return;
    }
    const wanted = asString(body.modelId);
    const model = wanted ? record.models.find((m) => m.id === wanted) : record.models.find((m) => m.enabled);
    if (!model) {
      sendJson(ctx.res, 400, { error: 'no_model', message: '这个供应商还没有可用模型，先「刷新清单」或打开某个模型的开关' });
      return;
    }
    const kind = record.kind === 'ollama' ? 'local' : 'remote';
    const prefs = loadPrefs(workspaceRoot, viewer.role, viewer.userId);
    prefs.model = { ...prefs.model, provider: pickProviderOf(record.kind), model: model.id, baseUrl: record.baseUrl, kind };
    savePrefs(workspaceRoot, viewer.role, prefs, viewer.userId);
    const key = providerKeyOf(workspaceRoot, viewer.userId, record.id);
    if (key) {
      const secrets = readSecrets(workspaceRoot);
      secrets[viewer.userId] = key;
      secrets[providerSecretKey(viewer.userId, record.id)] = key;
      writeSecrets(workspaceRoot, secrets);
    }
    // 同时写启动档案，否则重启后装配仍读不到这个账号的选择，界面就会「保存了却没生效」
    writeSavedMainProfile(workspaceRoot, { userId: viewer.userId, model: model.id, baseUrl: record.baseUrl, kind });
    audit.record({
      actor: { id: viewer.userId, role: viewer.role, name: '设置' },
      action: 'settings.providers.activate',
      target: record.id,
      outcome: 'ok',
      detail: { model: model.id, baseUrl: record.baseUrl },
    });
    sendJson(ctx.res, 200, {
      model: loadPrefs(workspaceRoot, viewer.role, viewer.userId).model,
      applyHint: '已写入当前主模型；后端重启后由启动流程装配生效。',
    });
  });
}