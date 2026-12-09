/** 电脑控制白名单与动作分级：先定义「允许碰什么」，再谈「怎么碰」 */
import type { RiskLevel } from '../../../../packages/sdk/src/index.ts';

export interface WhitelistEntry { id: string; label: string; kind: 'app' | 'site'; note: string }

export interface ComputerAction {
  kind: 'observe' | 'input' | 'app' | 'external';
  target: string;
  summary: string;
}

/** 允许被操控的应用：只列办公与教学常用软件，未列入的一律拒绝 */
const APPS: WhitelistEntry[] = [
  { id: 'browser', label: '浏览器', kind: 'app', note: '仅访问白名单站点，禁止安装扩展与改设置' },
  { id: 'spreadsheet', label: '表格（Excel / WPS 表格）', kind: 'app', note: '仅处理用户在前端指定的数据文件' },
  { id: 'writer', label: '文档（Word / WPS 文字）', kind: 'app', note: '仅生成与另存产出的文稿' },
  { id: 'slides', label: '演示（PowerPoint / WPS 演示）', kind: 'app', note: '仅生成课件产物' },
  { id: 'explorer', label: '文件管理器', kind: 'app', note: '仅限工作区与用户指定目录的只读浏览' },
];

/** 允许访问的站点：比赛与教育公开信息源；未列入的站点默认拒绝 */
const SITES: WhitelistEntry[] = [
  { id: 'edu-gov', label: '教育部 / 省教育厅公开页', kind: 'site', note: '只读采集通知与规程原文' },
  { id: 'skill-gov', label: '职业院校技能大赛官方页', kind: 'site', note: '赛项、规程、时间线采集' },
  { id: 'edu-platform', label: '校级教学平台', kind: 'site', note: '成绩与课表只读同步' },
];

/** 永久禁止的动作类别：命中即 L4，不提供人工确认通道 */
export const BLOCKED_KINDS = [
  '系统设置与注册表',
  '磁盘分区、格式化与系统目录删除',
  '用户账户与权限变更',
  '网络代理与防火墙',
  '安装或卸载、关闭安全软件',
];

const FATAL: RegExp[] = [
  /reg\s+delete/i,
  /diskpart/i,
  /format\s+[a-z]:/i,
  /shutdown/i,
  /\u7cfb\u7edf\u76d8/
];

export function whitelist(): { apps: WhitelistEntry[]; sites: WhitelistEntry[]; blocked: string[] } {
  return { apps: APPS.map((a) => ({ ...a })), sites: SITES.map((s) => ({ ...s })), blocked: [...BLOCKED_KINDS] };
}

export function isWhitelisted(target: string): boolean {
  const t = target.trim().toLowerCase();
  if (!t) return false;
  return [...APPS, ...SITES].some((e) => e.id === t || e.label.toLowerCase().includes(t));
}

/** 分级：观察只读；点击/键入与打开应用属跨界但有界（L2）；对外提交 L3；命中禁止项 L4 */
export function riskOf(action: ComputerAction): { level: RiskLevel; reason: string } {
  const body = action.target + ' ' + action.summary;
  if (FATAL.some((p) => p.test(body))) return { level: 'L4', reason: '命中破坏性动作黑名单，永久禁止' };
  if (action.kind === 'observe') return { level: 'L0', reason: '屏幕/窗口观察为只读动作' };
  if (action.kind === 'external') return { level: 'L3', reason: '对外提交数据不可逆，必须人工确认' };
  if (action.kind === 'app') return { level: 'L2', reason: '启动白名单应用，影响限于本机会话' };
  return { level: 'L2', reason: '本机输入（点击/键入），不经人工确认不得批量执行' };
}

/** 执行前校验：返回拒绝原因而不是抛异常，便于把拒绝理由展示给用户 */
export function assertAllowed(action: ComputerAction): { ok: true } | { ok: false; reason: string } {
  const risk = riskOf(action);
  if (risk.level === 'L4') return { ok: false, reason: risk.reason };
  if (action.kind !== 'observe' && !isWhitelisted(action.target)) {
    return { ok: false, reason: '不在白名单内：' + action.target + '（请在设置中心申请加入白名单）' };
  }
  return { ok: true };
}
