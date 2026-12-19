/** 设置窗口的上下文与分区目录：各端只负责把数据装进来，窗口结构在这里定义一次 */
import type { DiagReport, ModelStatus, PrefsVersionView, SessionRecord, UserPrefs } from '@superedu/sdk';
import type { IconName } from '../icons/icon-paths.ts';
import type { ThemeMode } from '../theme/useTheme.ts';

export interface SettingsAccount {
  name: string;
  account: string;
  roleLabel: string;
  orgName: string;
  /** 游客 / 只读这类需要明说的身份标记 */
  badge: string;
}

export interface SettingsHealth {
  ok: boolean;
  model: string;
  workspace: string;
  uptimeSeconds: number;
}

export interface SettingsContext {
  prefs: UserPrefs;
  status: ModelStatus;
  themeMode: ThemeMode;
  resolved: 'light' | 'dark';
  busy: boolean;
  testText: string;
  /** 生图连通性探测结果：与对话模型分开显示，避免两条结论混在一起 */
  imageTestText: string;
  versions: PrefsVersionView[];
  account: SettingsAccount;
  sessions: SessionRecord[];
  health: SettingsHealth | null;
  /** 最近一次保存/失败的结果文案，显示在底栏，不打断操作 */
  notice: string;
  /** 能力位连通性探测结果：按能力位分开存，别把四条路由的结论混成一句 */
  routeTestText: Record<string, string>;
  /** 系统自检报告：还没跑过就是 null */
  diagnostics: DiagReport | null;
  /** 自检进行中 */
  diagnosing: boolean;
}

export type SettingsSectionKey =
  | 'general' | 'profile' | 'appearance' | 'providers' | 'notify' | 'privacy' | 'account' | 'history' | 'about';

export interface SettingsSectionMeta {
  key: SettingsSectionKey;
  label: string;
  hint: string;
  icon: IconName;
}

/** 分区顺序就是用户配置设置时的心智顺序：先通用，再外观，再到模型与通知，最后是账号与版本 */
export const SETTINGS_SECTIONS: SettingsSectionMeta[] = [
  { key: 'general', label: '通用', hint: '启动页 · 写权限 · 会话列表', icon: 'grid' },
  { key: 'profile', label: '我的画像', hint: '课程 · 领域 · 关注 · 目标', icon: 'user' },
  { key: 'appearance', label: '外观与主题', hint: '浅色 / 深色 / 跟随系统', icon: 'monitor' },
  { key: 'providers', label: '模型与算力', hint: '供应商 · 拉取模型 · 生图 · 能力位', icon: 'nib' },
  { key: 'notify', label: '通知', hint: '任务完成 · 审批 · 广场', icon: 'bell' },
  { key: 'privacy', label: '隐私与数据', hint: '可见性 · 诊断信息', icon: 'shield' },
  { key: 'account', label: '账号与安全', hint: '身份 · 在线会话', icon: 'folder' },
  { key: 'history', label: '版本与回滚', hint: '设置改动留档', icon: 'book' },
  { key: 'about', label: '关于与诊断', hint: '版本 · 工作区 · 服务状态', icon: 'settings' },
];