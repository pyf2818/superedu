/** 设置存储：偏好与密钥按登录账号（user id）落盘；密钥只上行、不下行
 * 单独成文件的原因：路由层与「版本历史/回滚」都要读写同一份偏好，避免两个模块互相 import */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import { sendJson } from '../http/respond.ts';
import { sideOf } from '../http/identity.ts';
import type { ModelPref, ModelStatus, UserPrefs } from '../../../../packages/sdk/src/index.ts';

export type Role = 'teacher' | 'student';

/** 演示账号兜底表：仅用于未接入认证的旧脚本直连场景，正常运行都由会话提供 userId */
const USER_IDS: Record<Role, string> = { teacher: 'u-teacher-001', student: 'u-student-001' };

export function prefsDir(root: string): string {
  const dir = join(root, '.data', 'prefs');
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function defaults(role: Role): UserPrefs {
  return {
    role,
    theme: 'system',
    locale: 'zh-CN',
    model: { provider: 'offline-script', model: 'superedu-offline-script', baseUrl: '', hasKey: false, kind: 'remote' },
    notifications: { taskDone: true, approvalNeeded: true, plazaReply: true, competitionDeadline: true },
    privacy: { plazaPublishPublic: true, kbPublicRead: true, sendDiagnostics: false },
    updatedAt: new Date().toISOString(),
  };
}

function readJson<T>(file: string): T | null {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function readSecrets(root: string): Record<string, string> {
  return readJson<Record<string, string>>(join(prefsDir(root), 'secrets.json')) ?? {};
}

export function writeSecrets(root: string, secrets: Record<string, string>): void {
  const file = join(prefsDir(root), 'secrets.json');
  writeFileSync(file, JSON.stringify(secrets, null, 2), 'utf8');
  try { chmodSync(file, 0o600); } catch { /* Windows 可能不支持，忽略 */ }
}

export function mask(key: string): string {
  return key.length <= 8 ? '****' : key.slice(0, 3) + '…' + key.slice(-4);
}

export function loadPrefs(root: string, role: Role, userId = USER_IDS[role]): UserPrefs {
  const base = defaults(role);
  const raw = readJson<Partial<UserPrefs>>(join(prefsDir(root), userId + '.json'));
  if (!raw) return base;
  const merged: UserPrefs = {
    ...base,
    ...raw,
    role,
    model: { ...base.model, ...(raw.model ?? {}) },
    notifications: { ...base.notifications, ...(raw.notifications ?? {}) },
    privacy: { ...base.privacy, ...(raw.privacy ?? {}) },
  };
  const key = readSecrets(root)[userId];
  merged.model.hasKey = Boolean(key);
  if (key) merged.model.keyMasked = mask(key);
  return merged;
}

export function savePrefs(root: string, role: Role, prefs: UserPrefs, userId = USER_IDS[role]): void {
  const hasKey = Boolean(readSecrets(root)[userId]);
  const payload = { ...prefs, role, model: { ...prefs.model, hasKey }, updatedAt: new Date().toISOString() };
  writeFileSync(join(prefsDir(root), userId + '.json'), JSON.stringify(payload, null, 2), 'utf8');
}

export function pickTheme(value: string): UserPrefs['theme'] {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

export function pickProvider(value: string): ModelPref['provider'] {
  return value === 'openai-compat' || value === 'ollama' || value === 'custom' ? value : 'offline-script';
}

/** 设置页的「我」：userId 与会话绑定，role 只用于界面形态（学生/教师两套） */
export function viewerOf(identity: { userId: string; role: string } | null, res: ServerResponse): { userId: string; role: Role } | null {
  if (!identity) {
    sendJson(res, 401, { error: 'unauthenticated', message: '会话缺失或已过期，请重新登录' });
    return null;
  }
  return { userId: identity.userId, role: sideOf(identity.role as never) };
}

/** 状态两段式：有没有保存过外部模型档案 / 保存的档案有没有生效；不含密钥任何信息 */
export function buildStatus(
  workspaceRoot: string,
  role: Role,
  userId: string,
  activeModelLabel: () => string,
  profileApplied: () => boolean,
): ModelStatus {
  const model = loadPrefs(workspaceRoot, role, userId).model;
  const savedProfile = model.provider !== 'offline-script' && model.baseUrl.length > 0;
  const applied = profileApplied();
  const hint = !savedProfile
    ? '尚未保存外部模型配置，当前使用离线脚本模型：只验证流程，不产生教学结论。'
    : applied
      ? '当前生效模型来自工作区保存的配置或环境变量。'
      : '保存的配置尚未生效：重启后端服务（npm run dev:api）后由启动流程读取并注入。';
  return { activeLabel: activeModelLabel(), applied, savedProfile, hint };
}