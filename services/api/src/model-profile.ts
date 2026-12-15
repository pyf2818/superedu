/** 启动期模型配置：把工作区保存的模型档案注入运行时环境（环境变量优先） */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defaultRouting, routingProfiles } from './routes/settings-routing.ts';
import type { CapabilityRouting } from '../../../packages/sdk/src/index.ts';
import type { ProviderProfile } from './routes/settings-routing.ts';

interface SavedModelProfile {
  provider?: string;
  model?: string;
  baseUrl?: string;
  kind?: 'remote' | 'local';
}

function readJson<T>(file: string): T | null {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function loadSavedModelEnv(workspaceRoot: string): Record<string, string> {
  const dir = join(workspaceRoot, '.data', 'prefs');
  const env: Record<string, string> = {};
  const teacher = readJson<{ model?: SavedModelProfile }>(join(dir, 'u-teacher-001.json'));
  const student = readJson<{ model?: SavedModelProfile }>(join(dir, 'u-student-001.json'));
  const prefs = teacher ?? student;
  const model = prefs?.model;
  if (!model) return env;

  if (model.baseUrl) env.SUPEREDU_MODEL_BASE_URL = model.baseUrl;
  if (model.model) env.SUPEREDU_MODEL_NAME = model.model;
  if (model.kind === 'local') env.SUPEREDU_MODEL_KIND = 'local';

  const secrets = readJson<Record<string, string>>(join(dir, 'secrets.json'));
  const key = secrets?.['u-teacher-001'] ?? secrets?.['u-student-001'];
  if (key) env.SUPEREDU_MODEL_API_KEY = key;

  // 生图模型单独一组变量：没配置就什么都不注入，工具会明确报「未配置」而不是乱调接口
  const image = (prefs as { image?: { enabled?: boolean; provider?: string; model?: string; baseUrl?: string; size?: string } }).image;
  if (image?.enabled && image.baseUrl) {
    env.SUPEREDU_IMAGE_BASE_URL = image.baseUrl;
    if (image.model) env.SUPEREDU_IMAGE_MODEL = image.model;
    if (image.provider) env.SUPEREDU_IMAGE_PROVIDER = image.provider;
    if (image.size) env.SUPEREDU_IMAGE_SIZE = image.size;
    const imageKey = secrets?.['u-teacher-001:image'] ?? secrets?.['u-student-001:image'];
    if (imageKey) env.SUPEREDU_IMAGE_API_KEY = imageKey;
  }
  return env;
}

export function savedProfileApplied(workspaceRoot: string, env: Record<string, string | undefined>): boolean {
  const saved = loadSavedModelEnv(workspaceRoot);
  const active = env.SUPEREDU_MODEL_BASE_URL ?? '';
  return Boolean(active) && active === saved.SUPEREDU_MODEL_BASE_URL;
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
