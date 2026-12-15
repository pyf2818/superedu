/**
 * 设置版本历史与回滚：每次偏好保存/密钥变更都留一条版本，可回滚到任意历史版本。
 * 两条硬规则：版本按账号隔离；密钥明文永不进历史，回滚只恢复偏好、不恢复密钥。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { scopedOrReject } from '../http/identity.ts';
import type { UserPrefs } from '../../../../packages/sdk/src/index.ts';
import type { AuditStore } from '../audit/store.ts';
import { defaults, loadPrefs, prefsDir, savePrefs, viewerOf } from './settings-prefs.ts';

export type VersionAction = 'save' | 'key-set' | 'key-clear' | 'rollback';

export interface PrefsVersion {
  version: number;
  at: string;
  action: VersionAction;
  actor: string;
  changed: string[];
  prefs: UserPrefs;
}

const KEEP = 20;

function historyFile(root: string, userId: string): string {
  const dir = join(prefsDir(root), 'history');
  mkdirSync(dir, { recursive: true });
  return join(dir, userId + '.json');
}

function readHistory(root: string, userId: string): PrefsVersion[] {
  const file = historyFile(root, userId);
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as PrefsVersion[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendVersion(
  root: string,
  userId: string,
  entry: { action: VersionAction; actor: string; changed: string[]; prefs: UserPrefs },
): PrefsVersion {
  const list = readHistory(root, userId);
  const version: PrefsVersion = {
    version: (list.at(-1)?.version ?? 0) + 1,
    at: new Date().toISOString(),
    action: entry.action,
    actor: entry.actor,
    changed: entry.changed,
    // 快照里剥掉任何密钥痕迹：只留 hasKey 布尔值
    prefs: {
      ...entry.prefs,
      model: { ...entry.prefs.model, keyMasked: undefined, hasKey: Boolean(entry.prefs.model.hasKey) },
      image: { ...entry.prefs.image, keyMasked: undefined, hasKey: Boolean(entry.prefs.image?.hasKey) },
    },
  };
  list.push(version);
  writeFileSync(historyFile(root, userId), JSON.stringify(list.slice(-KEEP), null, 2), 'utf8');
  return version;
}

export function listVersions(root: string, userId: string): PrefsVersion[] {
  return readHistory(root, userId).slice().reverse();
}

export function readVersion(root: string, userId: string, version: number): PrefsVersion | undefined {
  return readHistory(root, userId).find((v) => v.version === version);
}

/** 变更点：顶层键与 model 子字段逐项比，供版本列表显示「这次改了什么」 */
const MODEL_KEYS = ['provider', 'model', 'baseUrl', 'kind'] as const;
const IMAGE_KEYS = ['enabled', 'provider', 'model', 'baseUrl', 'size'] as const;
const TOP_KEYS = ['theme', 'locale'] as const;

export function diffPrefs(before: UserPrefs, after: UserPrefs): string[] {
  const changed: string[] = [];
  for (const key of TOP_KEYS) if (before[key] !== after[key]) changed.push(key);
  for (const key of MODEL_KEYS) if (before.model[key] !== after.model[key]) changed.push('model.' + key);
  for (const key of IMAGE_KEYS) if (before.image?.[key] !== after.image?.[key]) changed.push('image.' + key);
  if (JSON.stringify(before.workbench) !== JSON.stringify(after.workbench)) changed.push('workbench');
  if (JSON.stringify(before.notifications) !== JSON.stringify(after.notifications)) changed.push('notifications');
  if (JSON.stringify(before.privacy) !== JSON.stringify(after.privacy)) changed.push('privacy');
  // 壁纸与能力位路由同样要能回滚：老版本快照没有这两个字段，按默认值比对
  if (JSON.stringify(before.appearance ?? defaults(before.role).appearance) !== JSON.stringify(after.appearance ?? defaults(after.role).appearance)) {
    changed.push('appearance');
  }
  if (JSON.stringify(before.routing ?? defaults(before.role).routing) !== JSON.stringify(after.routing ?? defaults(after.role).routing)) {
    changed.push('routing');
  }
  return changed.length ? changed : ['（无字段变化）'];
}

export function registerSettingsVersionRoutes(router: Router, workspaceRoot: string, audit: AuditStore): void {
  router.get('/api/v1/settings/versions', ({ res, identity }) => {
    const viewer = viewerOf(identity, res);
    if (!viewer) return;
    const versions = listVersions(workspaceRoot, viewer.userId).map((v) => ({
      version: v.version,
      at: v.at,
      action: v.action,
      actor: v.actor,
      changed: v.changed,
      theme: v.prefs.theme,
      provider: v.prefs.model.provider,
      model: v.prefs.model.model,
      hasKey: Boolean(v.prefs.model.hasKey),
      // 旧版本快照没有工作台偏好：用该角色的默认值兜底，不把 undefined 甩给界面
      workbench: v.prefs.workbench ?? defaults(v.prefs.role).workbench,
    }));
    sendJson(res, 200, {
      versions,
      count: versions.length,
      keep: KEEP,
      note: '只记录偏好与「是否已配置密钥」，密钥明文不写入历史；回滚只恢复偏好，不恢复密钥。',
    });
  });

  router.post('/api/v1/settings/rollback', async ({ req, res, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const viewer = viewerOf(scope.identity, res);
    if (!viewer) return;
    const version = Number(body.version);
    if (!Number.isFinite(version)) {
      sendJson(res, 400, { error: 'bad_version', message: '需要 version（历史版本号）' });
      return;
    }
    const target = readVersion(workspaceRoot, viewer.userId, version);
    if (!target) {
      sendJson(res, 404, { error: 'version_not_found', message: '没有这个版本：' + version + '（版本按账号隔离，只能回滚自己的历史）' });
      return;
    }
    const current = loadPrefs(workspaceRoot, viewer.role, viewer.userId);
    const restored: UserPrefs = {
      ...target.prefs,
      role: viewer.role,
      // 密钥不随回滚变化：保留当前密钥状态
      model: { ...target.prefs.model, hasKey: current.model.hasKey, keyMasked: current.model.keyMasked },
      // 老版本快照没有生图配置：用默认值兜底，并保留当前生图密钥状态
      image: {
        ...(target.prefs.image ?? defaults(viewer.role).image),
        hasKey: current.image.hasKey,
        keyMasked: current.image.keyMasked,
      },
      // 壁纸与能力位路由：老快照里没有，用默认值兜底，回滚后界面不会出现空字段
      appearance: target.prefs.appearance ?? defaults(viewer.role).appearance,
      routing: target.prefs.routing ?? defaults(viewer.role).routing,
      updatedAt: new Date().toISOString(),
    };
    savePrefs(workspaceRoot, viewer.role, restored, viewer.userId);
    const record = appendVersion(workspaceRoot, viewer.userId, {
      action: 'rollback',
      actor: viewer.userId,
      changed: diffPrefs(current, restored),
      prefs: restored,
    });
    audit.record({
      actor: { id: viewer.userId, role: viewer.role, name: scope.identity.name },
      action: 'settings.prefs.rollback',
      target: viewer.userId,
      outcome: 'ok',
      detail: { fromVersion: version, newVersion: record.version, changed: record.changed },
    });
    sendJson(res, 200, {
      prefs: loadPrefs(workspaceRoot, viewer.role, viewer.userId),
      // 两种读法都保留：老脚本读 restored，新界面读 from / newVersion
      restored: { version: record.version, fromVersion: version, changed: record.changed },
      from: { version: target.version, at: target.at, action: target.action, changed: target.changed },
      changed: record.changed,
      newVersion: record.version,
      note: '已回滚偏好；密钥不参与回滚，模型连通性请在设置页重新测试。',
    });
  });
}