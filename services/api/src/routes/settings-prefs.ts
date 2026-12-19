/** 设置存储：偏好与密钥按登录账号（user id）落盘；密钥只上行、不下行
 * 单独成文件的原因：路由层与「版本历史/回滚」都要读写同一份偏好，避免两个模块互相 import */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import { sendJson } from '../http/respond.ts';
import { clearApplied } from '../model-profile-cache.ts';
import { sideOf } from '../http/identity.ts';
import type { ImageModelPref, ModelPref, ModelStatus, UserPrefs } from '../../../../packages/sdk/src/index.ts';
import { defaultUserProfile } from '../../../../packages/sdk/src/index.ts';
import { defaultAppearance } from './settings-appearance.ts';
import { defaultRouting } from './settings-routing.ts';

export type Role = 'teacher' | 'student';

/** 演示账号兜底表：仅用于未接入认证的旧脚本直连场景，正常运行都由会话提供 userId */
const USER_IDS: Record<Role, string> = { teacher: 'u-teacher-001', student: 'u-student-001' };

export function prefsDir(root: string): string {
  const dir = join(root, '.data', 'prefs');
  if (!dirs.has(dir)) { mkdirSync(dir, { recursive: true }); dirs.add(dir); }
  return dir;
}

export function defaults(role: Role): UserPrefs {
  return {
    role,
    theme: 'system',
    locale: 'zh-CN',
    // 默认什么都不配：产品不自带模型，配置由使用者在设置页填
    model: { provider: 'openai-compat', model: '', baseUrl: '', hasKey: false, kind: 'remote' },
    // 生图模型默认关闭：没配就不让 agent 假装能出图
    image: { enabled: false, provider: 'openai-images', model: '', baseUrl: '', size: '1024x1024', hasKey: false },
    // 工作台默认形态：打开先到首页、新任务可写工作区、会话列表 10 条、产物自动打开
    workbench: { startPage: 'home', defaultSandbox: 'workspace-write', sessionListSize: 10, compactSidebar: false, autoOpenArtifact: true },
    notifications: { taskDone: true, approvalNeeded: true, plazaReply: true, competitionDeadline: true },
    privacy: { plazaPublishPublic: true, kbPublicRead: true, sendDiagnostics: false },
    profile: defaultUserProfile(),
    // 外观默认无壁纸：壁纸是个人口味，不该默认给所有人套一层渐变
    appearance: defaultAppearance(),
    // 能力位默认全部跟随主模型
    routing: defaultRouting(),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * 偏好/密钥文件缓存（单进程）：读一次解析结果常驻内存，所有写路径经 savePrefs/writeSecrets 主动失效。
 * 不做 stat 校验：Windows 上 statSync 对不存在文件比 readFileSync 还慢，反而放大延迟。
 * 单进程内所有写入都走本文件的两个函数，缓存不会陈旧；外部手工改文件需重启服务（与本项目的
 * 「配置改完重启生效」口径一致，见 buildStatus 提示）。
 */
interface CacheEntry<T> { value: T }
const fileCache = new Map<string, CacheEntry<unknown>>();
const dirs = new Set<string>();

function cachedJson<T>(file: string, fallback: T): T {
  const hit = fileCache.get(file) as CacheEntry<T> | undefined;
  if (hit) return hit.value;
  const value = readJson<T>(file) ?? fallback;
  fileCache.set(file, { value });
  return value;
}

function invalidate(file: string): void {
  fileCache.delete(file);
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
  return cachedJson(join(prefsDir(root), 'secrets.json'), {});
}

export function writeSecrets(root: string, secrets: Record<string, string>): void {
  const file = join(prefsDir(root), 'secrets.json');
  writeFileSync(file, JSON.stringify(secrets, null, 2), 'utf8');
  try { chmodSync(file, 0o600); } catch { /* Windows 可能不支持，忽略 */ }
  invalidate(file);
}

export function mask(key: string): string {
  return key.length <= 8 ? '****' : key.slice(0, 3) + '…' + key.slice(-4);
}

export function loadPrefs(root: string, role: Role, userId = USER_IDS[role]): UserPrefs {
  const base = defaults(role);
  const file = join(prefsDir(root), userId + '.json');
  const raw = cachedJson<Partial<UserPrefs> | null>(file, null);
  if (!raw) return base;
  const merged: UserPrefs = {
    ...base,
    ...raw,
    role,
    model: { ...base.model, ...(raw.model ?? {}) },
    image: { ...base.image, ...(raw.image ?? {}) },
    workbench: { ...base.workbench, ...(raw.workbench ?? {}) },
    notifications: { ...base.notifications, ...(raw.notifications ?? {}) },
    privacy: { ...base.privacy, ...(raw.privacy ?? {}) },
    profile: { ...base.profile, ...(raw.profile ?? {}) },
    // 老版本偏好文件里没有壁纸与路由：用默认值兜底，避免界面读到 undefined
    appearance: { ...base.appearance, ...(raw.appearance ?? {}) },
    routing: { ...base.routing, ...(raw.routing ?? {}) },
  };
  const secrets = readSecrets(root);
  const key = secrets[userId];
  merged.model.hasKey = Boolean(key);
  if (key) merged.model.keyMasked = mask(key);
  const imageKey = secrets[imageSecretKey(userId)];
  merged.image = { ...merged.image, hasKey: Boolean(imageKey) };
  if (imageKey) merged.image.keyMasked = mask(imageKey);
  return merged;
}

/** 生图密钥的存储键：与对话密钥并存于同一份 secrets 文件，但键名区分，回滚互不影响 */
export function imageSecretKey(userId: string): string {
  return userId + ':image';
}

export function savePrefs(root: string, role: Role, prefs: UserPrefs, userId = USER_IDS[role]): void {
  const secrets = readSecrets(root);
  const hasKey = Boolean(secrets[userId]);
  const imageHasKey = Boolean(secrets[imageSecretKey(userId)]);
  const payload = {
    ...prefs,
    role,
    model: { ...prefs.model, hasKey },
    image: { ...prefs.image, hasKey: imageHasKey },
    updatedAt: new Date().toISOString(),
  };
  const file = join(prefsDir(root), userId + '.json');
  writeFileSync(file, JSON.stringify(payload, null, 2), 'utf8');
  invalidate(file);
  clearApplied();
}

/** 生图接入方式白名单：只认这四类，避免存进一个跑不起来的名字 */
export function pickImageProvider(value: string): ImageModelPref['provider'] {
  return value === 'dashscope' || value === 'comfyui' || value === 'sd-webui' ? value : 'openai-images';
}

/** 出图尺寸只接受 WxH 且两边为 64 的倍数、边长 ≤ 2048，防止写个离谱值把服务打挂 */
export function pickImageSize(value: string): string {
  const match = /^(\d{2,4})x(\d{2,4})$/i.exec((value ?? '').trim());
  if (!match) return '1024x1024';
  const width = Number(match[1]);
  const height = Number(match[2]);
  const ok = (n: number) => n >= 256 && n <= 2048 && n % 64 === 0;
  return ok(width) && ok(height) ? width + 'x' + height : '1024x1024';
}

export function pickTheme(value: string): UserPrefs['theme'] {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

export function pickStartPage(value: string): UserPrefs['workbench']['startPage'] {
  return value === 'teaching' || value === 'office' || value === 'competition' ? value : 'home';
}

export function pickSandbox(value: string): UserPrefs['workbench']['defaultSandbox'] {
  return value === 'read-only' ? 'read-only' : 'workspace-write';
}

/** 会话列表长度只在 5/10/20 三档里取：不做任意整数，避免侧栏被一个手滑的数字撑爆 */
export function pickSessionSize(value: number): number {
  const allowed = [5, 10, 20];
  if (!Number.isFinite(value)) return 10;
  return allowed.reduce((best, item) => (Math.abs(item - value) < Math.abs(best - value) ? item : best), 10);
}

export function pickProvider(value: string): ModelPref['provider'] {
  // 旧的 offline-script（脚本模型）已下线：历史偏好按「OpenAI 兼容」处理，让人去填真实地址
  return value === 'ollama' || value === 'custom' ? value : 'openai-compat';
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
  /** 已加载的偏好：调用方传进来就不必再读一遍（缓存未命中时省一次 IO） */
  loaded?: UserPrefs,
): ModelStatus {
  const model = (loaded ?? loadPrefs(workspaceRoot, role, userId)).model;
  const savedProfile = model.baseUrl.length > 0;
  const applied = profileApplied();
  const hint = !savedProfile
    ? '尚未保存模型配置：产品不自带内置模型，配好模型名与接口地址并重启后端服务后才能执行任务。'
    : applied
      ? '当前生效模型来自工作区保存的配置或环境变量。'
      : '保存的配置尚未生效：重启后端服务（npm run dev:api）后由启动流程读取并注入。';
  return { activeLabel: activeModelLabel(), applied, savedProfile, hint };
}