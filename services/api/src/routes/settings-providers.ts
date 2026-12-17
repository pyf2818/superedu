/** 模型供应商的增删改查：列表 / 新增（保存即拉取）/ 改名改地址改密钥 / 单个模型开关 / 删除 */
import type { RouteContext, Router } from '../http/router.ts';
import type { AuditStore } from '../audit/store.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { scopedOrReject } from '../http/identity.ts';
import { readSecrets, viewerOf, writeSecrets } from './settings-prefs.ts';
import {
  modelCapabilityOf, newProviderId, normalizeBase, providerKeyOf, providerKindOf, providerSecretKey, providerView,
  pullModels, readProviders, writeProviders,
  type ProviderRecord,
} from './settings-providers-store.ts';

/** 统一的取「我」逻辑：设置只作用于本人账号 */
function me(ctx: RouteContext) {
  const scope = scopedOrReject(ctx.identity, ctx.res);
  if (!scope) return null;
  return viewerOf(scope.identity, ctx.res);
}

function findOf(ctx: RouteContext, items: ProviderRecord[]): ProviderRecord | undefined {
  return items.find((i) => i.id === (ctx.params.id ?? ''));
}

export function registerProviderRoutes(router: Router, workspaceRoot: string, audit: AuditStore): void {
  router.get('/api/v1/settings/providers', (ctx) => {
    const viewer = me(ctx);
    if (!viewer) return;
    const items = readProviders(workspaceRoot, viewer.userId).map((r) => providerView(r, workspaceRoot, viewer.userId));
    sendJson(ctx.res, 200, { items });
  });

  router.post('/api/v1/settings/providers', async (ctx) => {
    const viewer = me(ctx);
    if (!viewer) return;
    const body = await readBody(ctx.req);
    const name = asString(body.name).trim().slice(0, 60);
    const baseUrl = normalizeBase(asString(body.baseUrl));
    const key = asString(body.apiKey).trim();
    const kind = providerKindOf(asString(body.kind));
    if (!name) {
      sendJson(ctx.res, 400, { error: 'bad_name', message: '给供应商起个名字，便于在列表里区分' });
      return;
    }
    if (!baseUrl) {
      sendJson(ctx.res, 400, { error: 'bad_base_url', message: '请填写接口地址（例如 https://api.example.com/v1）' });
      return;
    }
    if (key && (key.length < 8 || /\s/.test(key))) {
      sendJson(ctx.res, 400, { error: 'bad_key', message: '密钥长度不足 8 位或含空白字符，请检查是否复制完整' });
      return;
    }
    const record: ProviderRecord = {
      id: newProviderId(), name, kind, baseUrl, enabled: true, models: [], createdAt: new Date().toISOString(),
    };
    if (key) {
      const secrets = readSecrets(workspaceRoot);
      secrets[providerSecretKey(viewer.userId, record.id)] = key;
      writeSecrets(workspaceRoot, secrets);
    }

    // 保存后立刻拉一次：拉不到也把供应商留着，让用户改地址重试，而不是把输入丢掉
    const pulled = await pullModels(baseUrl, kind, key);
    const now = new Date().toISOString();
    if (pulled.ok) {
      record.models = pulled.models;
      record.lastPullAt = now;
      record.status = { state: 'ok', detail: '已拉取到 ' + pulled.models.length + ' 个模型', at: now };
    } else {
      record.status = { state: 'failed', detail: pulled.message, latencyMs: pulled.latencyMs, at: now };
    }

    const items = readProviders(workspaceRoot, viewer.userId);
    items.push(record);
    writeProviders(workspaceRoot, viewer.userId, items);
    audit.record({
      actor: { id: viewer.userId, role: viewer.role, name: '设置' },
      action: 'settings.providers.create',
      target: record.id,
      outcome: pulled.ok ? 'ok' : 'error',
      detail: { name, baseUrl, kind, models: record.models.length, pullError: pulled.ok ? undefined : pulled.message },
    });
    sendJson(ctx.res, 200, { item: providerView(record, workspaceRoot, viewer.userId), pullError: pulled.ok ? null : pulled.message });
  });

  router.patch('/api/v1/settings/providers/:id', async (ctx) => {
    const viewer = me(ctx);
    if (!viewer) return;
    const items = readProviders(workspaceRoot, viewer.userId);
    const record = findOf(ctx, items);
    if (!record) {
      sendJson(ctx.res, 404, { error: 'not_found', message: '供应商不存在，可能已被删除' });
      return;
    }
    const body = await readBody(ctx.req);
    if (body.name !== undefined) record.name = asString(body.name).trim().slice(0, 60) || record.name;
    if (body.enabled !== undefined) record.enabled = body.enabled !== false;
    if (body.baseUrl !== undefined) {
      const next = normalizeBase(asString(body.baseUrl));
      if (next) record.baseUrl = next;
    }
    const key = asString(body.apiKey).trim();
    if (key && (key.length < 8 || /\s/.test(key))) {
      sendJson(ctx.res, 400, { error: 'bad_key', message: '密钥长度不足 8 位或含空白字符' });
      return;
    }
    if (key) {
      const secrets = readSecrets(workspaceRoot);
      secrets[providerSecretKey(viewer.userId, record.id)] = key;
      writeSecrets(workspaceRoot, secrets);
    }
    writeProviders(workspaceRoot, viewer.userId, items);
    sendJson(ctx.res, 200, { item: providerView(record, workspaceRoot, viewer.userId) });
  });

  router.patch('/api/v1/settings/providers/:id/models', async (ctx) => {
    const viewer = me(ctx);
    if (!viewer) return;
    const body = await readBody(ctx.req);
    const modelId = asString(body.modelId);
    const items = readProviders(workspaceRoot, viewer.userId);
    const record = findOf(ctx, items);
    if (!record) {
      sendJson(ctx.res, 404, { error: 'not_found', message: '供应商不存在' });
      return;
    }
    const model = record.models.find((m) => m.id === modelId);
    if (!model) {
      sendJson(ctx.res, 404, { error: 'not_found', message: '这个模型不在拉回来的清单里，请先刷新清单' });
      return;
    }
    model.enabled = body.enabled !== false;
    // 能力位与启用状态同一条路由改：前端一个下拉、一次 PATCH
    if (body.capability !== undefined) {
      model.capability = modelCapabilityOf(body.capability);
    }
    writeProviders(workspaceRoot, viewer.userId, items);
    sendJson(ctx.res, 200, { item: providerView(record, workspaceRoot, viewer.userId) });
  });

  router.post('/api/v1/settings/providers/:id/remove', (ctx) => {
    const viewer = me(ctx);
    if (!viewer) return;
    const id = ctx.params.id ?? '';
    if (!id) {
      sendJson(ctx.res, 400, { error: 'bad_id', message: '缺少供应商 id' });
      return;
    }
    const items = readProviders(workspaceRoot, viewer.userId);
    const next = items.filter((i) => i.id !== id);
    if (next.length === items.length) {
      sendJson(ctx.res, 404, { error: 'not_found', message: '供应商不存在' });
      return;
    }
    writeProviders(workspaceRoot, viewer.userId, next);
    // 删除供应商时连它的密钥一起清掉，避免留下无主的密钥
    if (providerKeyOf(workspaceRoot, viewer.userId, id)) {
      const secrets = readSecrets(workspaceRoot);
      const providerKey = secrets[providerSecretKey(viewer.userId, id)];
      delete secrets[providerSecretKey(viewer.userId, id)];
      // activate 会同时把密钥写进主密钥位（secrets[userId]）；删供应商时若主位还是这把钥匙，一并清掉，
      // 否则 loadPrefs 会读到一个无主的 key，model.hasKey 显示「还有密钥」而实际已无处可用
      if (providerKey && secrets[viewer.userId] === providerKey) delete secrets[viewer.userId];
      writeSecrets(workspaceRoot, secrets);
    }
    audit.record({
      actor: { id: viewer.userId, role: viewer.role, name: '设置' },
      action: 'settings.providers.remove',
      target: id,
      outcome: 'ok',
    });
    sendJson(ctx.res, 200, { ok: true });
  });
}