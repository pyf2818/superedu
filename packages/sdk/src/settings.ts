/**
 * 设置中心协议：外观 / 模型与算力 / 通知 / 隐私与数据。
 * 安全约定：密钥只上行、不下行。读取接口只返回 hasKey 与掩码，明文永不出后端。
 */
import { api } from './api.ts';

export type ThemePref = 'system' | 'light' | 'dark';
export type ModelProvider = 'offline-script' | 'openai-compat' | 'ollama' | 'custom';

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

export type SettingsPatch = Partial<Pick<UserPrefs, 'theme' | 'locale' | 'model' | 'notifications' | 'privacy'>>;

/** 身份由会话决定：偏好与密钥都挂在登录账号上，接口不再接受前端声明的 role */
export function fetchPrefs(): Promise<{ prefs: UserPrefs; status: ModelStatus }> {
  return api.get('/settings/prefs');
}

export function savePrefs(
  patch: Partial<Pick<UserPrefs, 'theme' | 'locale' | 'model' | 'notifications' | 'privacy'>>,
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
export type PrefsVersionAction = 'save' | 'key-set' | 'key-clear' | 'rollback';

/** 一条设置版本：只含偏好快照与变更摘要，永不含密钥明文 */
export interface PrefsVersion {
  version: number;
  at: string;
  action: PrefsVersionAction;
  actor: string;
  changed: string[];
  prefs: Pick<UserPrefs, 'theme' | 'locale' | 'model' | 'notifications' | 'privacy'>;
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
}

export function fetchPrefsVersions(): Promise<{ versions: PrefsVersionView[]; count: number; note: string }> {
  return api.get('/settings/versions');
}

export function rollbackPrefs(version: number): Promise<{ restored: boolean; from: PrefsVersionView; prefs: UserPrefs; status: ModelStatus }> {
  return api.post('/settings/rollback', { version });
}