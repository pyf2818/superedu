/** 启动期模型配置：把工作区保存的模型档案注入运行时环境（环境变量优先） */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defaultRouting, routingProfiles } from './routes/settings-routing.ts';
import { providerKeyOf, readProviders } from './routes/settings-providers-store.ts';
import { clearApplied, readApplied, writeApplied } from './model-profile-cache.ts';
import type { CapabilityRouting } from '../../../packages/sdk/src/index.ts';
import type { ProviderProfile } from './routes/settings-routing.ts';

interface SavedModelProfile {
  provider?: string;
  model?: string;
  baseUrl?: string;
  kind?: 'remote' | 'local';
}

/** 账号偏好文件里与本文件相关的两段：对话模型与生图设置 */
interface SavedPrefs {
  model?: SavedModelProfile;
  image?: { enabled?: boolean; provider?: string; model?: string; baseUrl?: string; size?: string };
}

/** 启动期主模型档案：由「设为主模型」写入，含所属账号，密钥仍从 secrets.json 按账号取，不在这里存明文 */
interface SavedMainProfile {
  userId: string;
  model: string;
  baseUrl: string;
  kind?: 'remote' | 'local';
  savedAt?: string;
}

function readJson<T>(file: string): T | null {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

/**
 * 供应商里标成「生图」的模型：一个供应商、一个 key、一套地址，
 * 比再单开一份「生图模型」配置更不容易配错，也不会出现两处地址不一致。
 */
function imageModelFromProviders(workspaceRoot: string, preferUserId?: string): { baseUrl: string; model: string; key: string } | null {
  const dir = join(workspaceRoot, '.data', 'prefs');
  if (!existsSync(dir)) return null;
  let userIds: string[] = [];
  try {
    userIds = readdirSync(dir)
      .filter((name) => name.endsWith('.providers.json'))
      .map((name) => name.slice(0, -'.providers.json'.length));
  } catch {
    return null;
  }
  // 先看当前活跃账号，再退到其他账号：谁先配好生图就用谁
  if (preferUserId && userIds.includes(preferUserId)) {
    userIds = [preferUserId, ...userIds.filter((id) => id !== preferUserId)];
  }
  for (const userId of userIds) {
    for (const record of readProviders(workspaceRoot, userId)) {
      if (!record.enabled) continue;
      const model = record.models.find((m) => m.enabled && m.capability === 'image');
      if (!model) continue;
      return { baseUrl: record.baseUrl, model: model.id, key: providerKeyOf(workspaceRoot, userId, record.id) };
    }
  }
  return null;
}

export function loadSavedModelEnv(workspaceRoot: string): Record<string, string> {
  const dir = join(workspaceRoot, '.data', 'prefs');
  const env: Record<string, string> = {};
  const secrets = readJson<Record<string, string>>(join(dir, 'secrets.json'));

  // 优先读「设为主模型」写下的档案：这样任何账号在设置里选的主模型都能在重启后生效，
  // 不再像以前那样只有演示账号的偏好会被装配到运行时。
  const main = readJson<SavedMainProfile>(join(dir, 'model-profile.json'));
  if (main?.baseUrl && main.model) {
    env.SUPEREDU_MODEL_BASE_URL = main.baseUrl;
    env.SUPEREDU_MODEL_NAME = main.model;
    if (main.kind === 'local') env.SUPEREDU_MODEL_KIND = 'local';
    const mainKey = secrets?.[main.userId];
    if (mainKey) env.SUPEREDU_MODEL_API_KEY = mainKey;
  }

  const teacher = readJson<SavedPrefs>(join(dir, 'u-teacher-001.json'));
  const student = readJson<SavedPrefs>(join(dir, 'u-student-001.json'));
  const prefs = teacher ?? student;
  const prefsUserId = teacher ? 'u-teacher-001' : student ? 'u-student-001' : undefined;
  const model = prefs?.model;

  if (model) {
    if (!env.SUPEREDU_MODEL_BASE_URL) {
      if (model.baseUrl) env.SUPEREDU_MODEL_BASE_URL = model.baseUrl;
      if (model.model) env.SUPEREDU_MODEL_NAME = model.model;
      if (model.kind === 'local') env.SUPEREDU_MODEL_KIND = 'local';

      const key = secrets?.['u-teacher-001'] ?? secrets?.['u-student-001'];
      if (key) env.SUPEREDU_MODEL_API_KEY = key;
    }
  }

  // 生图模型单独一组变量：没配置就什么都不注入，工具会明确报「未配置」而不是乱调接口。
  // 优先用供应商里标为「生图」的模型；没有才回落到旧的手填生图配置（兼容历史数据）。
  const image = prefs?.image;
  const fromProvider = imageModelFromProviders(workspaceRoot, prefsUserId);
  if (fromProvider) {
    env.SUPEREDU_IMAGE_BASE_URL = fromProvider.baseUrl;
    env.SUPEREDU_IMAGE_MODEL = fromProvider.model;
    env.SUPEREDU_IMAGE_PROVIDER = 'openai-images';
    env.SUPEREDU_IMAGE_SIZE = image?.size || '1024x1024';
    if (fromProvider.key) env.SUPEREDU_IMAGE_API_KEY = fromProvider.key;
  } else if (image?.enabled && image.baseUrl) {
    env.SUPEREDU_IMAGE_BASE_URL = image.baseUrl;
    if (image.model) env.SUPEREDU_IMAGE_MODEL = image.model;
    if (image.provider) env.SUPEREDU_IMAGE_PROVIDER = image.provider;
    if (image.size) env.SUPEREDU_IMAGE_SIZE = image.size;
    const imageKey = secrets?.['u-teacher-001:image'] ?? secrets?.['u-student-001:image'];
    if (imageKey) env.SUPEREDU_IMAGE_API_KEY = imageKey;
  }
  return env;
}

/**
 * 写入「启动期主模型档案」：设为主模型时调用。
 * 只存指向，不存密钥明文（密钥仍在 secrets.json，按 userId 取）。
 */
export function writeSavedMainProfile(workspaceRoot: string, profile: { userId: string; model: string; baseUrl: string; kind?: 'remote' | 'local' }): void {
  const dir = join(workspaceRoot, '.data', 'prefs');
  mkdirSync(dir, { recursive: true });
  const payload: SavedMainProfile = { ...profile, savedAt: new Date().toISOString() };
  writeFileSync(join(dir, 'model-profile.json'), JSON.stringify(payload, null, 2), 'utf8');
  clearApplied();
}

export function savedProfileApplied(workspaceRoot: string, env: Record<string, string | undefined>): boolean {
  const key = workspaceRoot + '\0' + (env.SUPEREDU_MODEL_BASE_URL ?? '');
  const hit = readApplied(key);
  if (hit !== undefined) return hit;
  const saved = loadSavedModelEnv(workspaceRoot);
  const active = env.SUPEREDU_MODEL_BASE_URL ?? '';
  const result = Boolean(active) && active === saved.SUPEREDU_MODEL_BASE_URL;
  writeApplied(key, result);
  return result;
}

/**
 * 能力位路由：读工作区里保存的路由配置，抽出配置完整的专属模型。
 * 读不到或字段不全就当没有——半成品路由不该在启动时变成一个连不上的 provider。
 */
export function loadSavedRouting(workspaceRoot: string): ProviderProfile[] {
  const dir = join(workspaceRoot, '.data', 'prefs');
  const teacher = readJson<{ routing?: CapabilityRouting }>(join(dir, 'u-teacher-001.json'));
  const student = readJson<{ routing?: CapabilityRouting }>(join(dir, 'u-student-001.json'));
  const routing = teacher?.routing ?? student?.routing ?? defaultRouting();
  return routingProfiles({ ...defaultRouting(), ...routing });
}
