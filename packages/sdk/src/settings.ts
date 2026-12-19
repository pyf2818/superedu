/**
 * 设置中心协议：通用 / 外观 / 模型与算力 / 通知 / 隐私与数据 / 账号。
 * 安全约定：密钥只上行、不下行。读取接口只返回 hasKey 与掩码，明文永不出后端。
 */
import { api } from './api.ts';

export type ThemePref = 'system' | 'light' | 'dark';
export type ModelProvider = 'openai-compat' | 'ollama' | 'custom';

/** 生图模型：与对话模型分开配，避免把「能聊天」当成「能出图」 */
export type ImageProvider = 'openai-images' | 'dashscope' | 'comfyui' | 'sd-webui';

export interface ImageModelPref {
  enabled: boolean;
  provider: ImageProvider;
  model: string;
  baseUrl: string;
  /** 出图尺寸，仅接受 WxH 形式，后端做白名单校验 */
  size: string;
  hasKey: boolean;
  keyMasked?: string;
  keySavedAt?: string;
}

export interface ModelPref {
  provider: ModelProvider;
  model: string;
  baseUrl: string;
  /** 是否已保存密钥（明文不返回） */
  hasKey: boolean;
  keyMasked?: string;
  /** 密钥保存时间，便于判断是否过期需要轮换 */
  keySavedAt?: string;
  kind: 'remote' | 'local';
}

/** 工作台偏好：影响「打开后默认是什么样」，与账号绑定、可回滚，不是浏览器本地开关 */
export type StartPage = 'home' | 'teaching' | 'office' | 'competition';

export interface WorkbenchPref {
  /** 打开工作台先落到哪一页 */
  startPage: StartPage;
  /** 新任务默认写权限：工作区可写 / 只读 */
  defaultSandbox: 'read-only' | 'workspace-write';
  /** 左侧会话列表保留多少条 */
  sessionListSize: number;
  /** 侧栏默认折叠，把宽度让给对话 */
  compactSidebar: boolean;
  /** 产物生成后自动打开预览（关掉就只在对话里提示） */
  autoOpenArtifact: boolean;
}

export interface NotificationPref {
  taskDone: boolean;
  approvalNeeded: boolean;
  plazaReply: boolean;
  competitionDeadline: boolean;
}

export interface PrivacyPref {
  plazaPublishPublic: boolean;
  kbPublicRead: boolean;
  sendDiagnostics: boolean;
}

/** 能力位：与内核 Capability 一一对应，决定某一类任务走哪个模型 */
export type ModelCapability = 'reasoning.long' | 'code.generation' | 'doc.office' | 'fast.chat';

export const CAPABILITIES: ModelCapability[] = ['reasoning.long', 'code.generation', 'doc.office', 'fast.chat'];

export const CAPABILITY_LABELS: Record<ModelCapability, string> = {
  'reasoning.long': '长文推理',
  'code.generation': '代码生成',
  'doc.office': '教案与文档',
  'fast.chat': '快速问答',
};

/** 某个能力位的模型指派：default=跟随主模型；custom=用这条专属配置 */
export interface CapabilityRoute {
  source: 'default' | 'custom';
  baseUrl: string;
  model: string;
  kind: 'remote' | 'local';
}

export type CapabilityRouting = Record<ModelCapability, CapabilityRoute>;

/** 壁纸预设：由服务端与前端共用同一份定义，用户不能注入任意 CSS */
export interface WallpaperPreset {
  id: string;
  label: string;
  /** 直接作为 background-image 使用；空串表示无壁纸 */
  css: string;
}

export const WALLPAPER_PRESETS: WallpaperPreset[] = [
  { id: 'none', label: '纯色（无壁纸）', css: '' },
  { id: 'dawn', label: '晨曦', css: 'linear-gradient(135deg, #dbeafe 0%, #ede9fe 50%, #fce7f3 100%)' },
  { id: 'forest', label: '林间', css: 'linear-gradient(135deg, #dcfce7 0%, #ecfccb 55%, #f0fdfa 100%)' },
  { id: 'dusk', label: '暮色', css: 'linear-gradient(135deg, #1e1b4b 0%, #4c1d95 55%, #831843 100%)' },
  { id: 'ocean', label: '海面', css: 'linear-gradient(135deg, #cffafe 0%, #a5f3fc 50%, #e0f2fe 100%)' },
];

/** 壁纸：预设渐变或自定义图片。自定义只允许 http/https 与 data:image，避免塞进任意脚本 */
export interface WallpaperPref {
  mode: 'none' | 'preset' | 'custom';
  preset: string;
  url: string;
  /** 遮罩浓度 0-100：越高越压暗，保证前景文字仍然可读 */
  dim: number;
}

export interface AppearancePref {
  wallpaper: WallpaperPref;
}

/** 默认壁纸：纯色、无遮罩 */
export function defaultWallpaperPref(): WallpaperPref {
  return { mode: 'none', preset: 'none', url: '', dim: 30 };
}

/** 自定义图片地址白名单：只收 http/https 与 base64 data:image，其余一律拒绝 */
export function isAllowedWallpaperUrl(url: string): boolean {
  const value = url.trim();
  if (!value) return false;
  if (value.length > 300 * 1024) return false;
  if (/^https?:\/\//i.test(value)) return true;
  return /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(value);
}

/** 壁纸最终生效的 background-image：预设走常量表，自定义走白名单校验过的地址 */
export function wallpaperCss(pref: WallpaperPref | undefined): string {
  if (!pref) return '';
  if (pref.mode === 'preset') {
    return WALLPAPER_PRESETS.find((p) => p.id === pref.preset)?.css ?? '';
  }
  if (pref.mode === 'custom' && isAllowedWallpaperUrl(pref.url)) {
    return 'url("' + pref.url.trim().replace(/"/g, '%22') + '")';
  }
  return '';
}

export interface UserProfile {
  courses: string;
  fields: string;
  interests: string;
  goals: string;
  bio: string;
}

export interface UserProfilePref extends UserProfile { enabled: boolean }

export function defaultUserProfile(): UserProfilePref {
  return { enabled: true, courses: '', fields: '', interests: '', goals: '', bio: '' };
}

export interface UserPrefs {
  role: 'teacher' | 'student';
  theme: ThemePref;
  locale: 'zh-CN' | 'en-US';
  model: ModelPref;
  /** 生图模型（课件插图、示意图）：默认关闭，未配置时工具明确报缺失 */
  image: ImageModelPref;
  workbench: WorkbenchPref;
  notifications: NotificationPref;
  privacy: PrivacyPref;
  /** 用户画像：独立开关控制是否注入 Agent */
  profile: UserProfilePref;
  /** 外观：壁纸 */
  appearance: AppearancePref;
  /** 能力位路由：不同任务可指派不同模型 */
  routing: CapabilityRouting;
  updatedAt: string;
}

export interface ModelStatus {
  /** 当前进程实际生效的模型（来自环境变量或工作区里保存的配置） */
  activeLabel: string;
  /** 保存的配置是否已生效（未生效通常是因为服务尚未重启） */
  applied: boolean;
  /** 是否保存过外部模型档案；未保存时界面不应提示“尚未生效” */
  savedProfile: boolean;
  hint: string;
}

export interface ModelTestResult {
  status: 'ok' | 'failed' | 'skipped';
  detail: string;
  latencyMs?: number;
}

export type SettingsPatch = Partial<Pick<UserPrefs, 'theme' | 'locale' | 'model' | 'image' | 'workbench' | 'notifications' | 'privacy' | 'appearance' | 'routing' | 'profile'>>;

/** 身份由会话决定：偏好与密钥都挂在登录账号上，接口不再接受前端声明的 role */
export function fetchPrefs(): Promise<{ prefs: UserPrefs; status: ModelStatus }> {
  return api.get('/settings/prefs');
}

export function savePrefs(
  patch: SettingsPatch,
): Promise<{ prefs: UserPrefs; status: ModelStatus }> {
  return api.post('/settings/prefs', { patch });
}

export function setModelKey(
  action: 'set' | 'clear',
  apiKey?: string,
): Promise<{ model: ModelPref; status: ModelStatus }> {
  return api.post('/settings/model-key', { action, apiKey });
}

export function testModel(): Promise<{ result: ModelTestResult }> {
  return api.post('/settings/model-test', {});
}

/** 生图模型密钥与对话密钥分开存：一个模型的 key 不应能替另一个模型签名 */
export function setImageKey(
  action: 'set' | 'clear',
  apiKey?: string,
): Promise<{ prefs: UserPrefs; status: ModelStatus }> {
  return api.post('/settings/image-key', { action, apiKey });
}

/** 探针只做「能不能连上」，不产生真实出图费用 */
export function testImageModel(): Promise<{ result: ModelTestResult }> {
  return api.post('/settings/image-test', {});
}
export type PrefsVersionAction = 'save' | 'key-set' | 'key-clear' | 'rollback';

/** 一条设置版本：只含偏好快照与变更摘要，永不含密钥明文 */
export interface PrefsVersion {
  version: number;
  at: string;
  action: PrefsVersionAction;
  actor: string;
  changed: string[];
  prefs: Pick<UserPrefs, 'theme' | 'locale' | 'model' | 'workbench' | 'notifications' | 'privacy'>;
}

export interface PrefsVersionView {
  version: number;
  at: string;
  action: PrefsVersionAction;
  actor: string;
  changed: string[];
  theme: UserPrefs['theme'];
  locale: UserPrefs['locale'];
  provider: ModelPref['provider'];
  model: string;
  hasKey: boolean;
  workbench: WorkbenchPref;
}

export function fetchPrefsVersions(): Promise<{ versions: PrefsVersionView[]; count: number; note: string }> {
  return api.get('/settings/versions');
}

/** 回滚只恢复偏好（含工作台偏好），密钥不参与；状态由调用方重新拉一次，避免两处口径不一致 */
export interface RollbackResult {
  prefs: UserPrefs;
  from: { version: number; at: string; action: PrefsVersionAction; changed: string[] } | null;
  changed: string[];
  newVersion: number;
  /** 兼容字段：老接口形状（新版本号 + 来源版本号） */
  restored?: { version: number; fromVersion: number; changed: string[] };
  note: string;
}

export function rollbackPrefs(version: number): Promise<RollbackResult> {
  return api.post('/settings/rollback', { version });
}

/** 能力位路由的单点连通性探测：只验「这个能力位配的模型能不能连上」，不发真实业务请求 */
export function testRouteModel(capability: ModelCapability): Promise<{
  result: ModelTestResult;
  capability: ModelCapability;
  /** 实际被探测的模型名 */
  target: string;
  /** 该能力位是否单独指派了模型 */
  routed: boolean;
  note: string;
}> {
  return api.post('/settings/route-test', { capability });
}

/** 系统自检：逐项检查配置与通道，给出结论与可执行的下一步 */
export interface DiagCheck {
  id: string;
  label: string;
  status: 'ok' | 'warn' | 'error' | 'skipped';
  detail: string;
  /** 可执行的下一步建议：没有就不给，不写「建议关注」这类空话 */
  fix?: string;
}

export interface DiagReport {
  checks: DiagCheck[];
  /** 汇总：ok/warn/error/skipped 各多少条 */
  summary: { ok: number; warn: number; error: number; skipped: number };
  /** 整体结论：有问题就是有问题，不做美化 */
  verdict: 'healthy' | 'degraded' | 'broken';
  ranAt: string;
  note: string;
}

export function diagnoseSystem(): Promise<DiagReport> {
  return api.get('/settings/diagnose');
}