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

export type SettingsPatch = Partial<Pick<UserPrefs, 'theme' | 'locale' | 'model' | 'image' | 'workbench' | 'notifications' | 'privacy'>>;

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