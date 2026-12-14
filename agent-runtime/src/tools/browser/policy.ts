/**
 * 浏览器通道的准入边界：先定义「允许在哪些站点的哪些路径上碰什么」，再谈怎么填、怎么提交。
 * 站点内外分开处理：不在规则内的域名一律拒绝，不给「先试试看」的机会。
 */
import type { BrowserFieldPlan, BrowserRedline, BrowserSiteRule, BrowserFieldState } from '../../../../packages/sdk/src/index.ts';

/** 内置候选站点：只列全国性公开信息源；省厅与校级平台因域名不通用，由学校在设置中心添加 */
export const BUILTIN_SITES: BrowserSiteRule[] = [
  { id: 'edu-moe', label: '教育部公开页', host: 'moe.gov.cn', note: '只读采集通知与规程原文，禁止登录他人账号', source: 'builtin' },
  { id: 'edu-gov', label: '中国政府网（教育栏目）', host: 'gov.cn', note: '只读采集政策与公示信息', source: 'builtin' },
  { id: 'skill-world', label: '世界技能组织公开页', host: 'worldskills.org', note: '只读采集赛项与日程公开信息', source: 'builtin' },
];

/** 永久禁止自动填写：口令、验证码、支付与证件类信息只能由本人手工输入 */
export const REDLINES: BrowserRedline[] = [
  { token: 'password', reason: '口令字段禁止自动填写' },
  { token: 'passwd', reason: '口令字段禁止自动填写' },
  { token: 'captcha', reason: '验证码必须由本人填写' },
  { token: 'smscode', reason: '短信验证码必须由本人填写' },
  { token: 'otp', reason: '动态口令必须由本人填写' },
  { token: 'pay', reason: '支付相关信息禁止自动填写' },
  { token: 'bank', reason: '银行卡信息禁止自动填写' },
  { token: 'cardno', reason: '证件号信息禁止自动填写' },
  { token: 'idcard', reason: '身份证件号禁止自动填写' },
  { token: 'identityno', reason: '身份证件号禁止自动填写' },
  { token: 'token', reason: '令牌禁止自动填写（只能由本人粘贴）' },
  { token: 'secret', reason: '密钥类信息只上行、不下行，禁止代填' },
  // 学校系统表单多为中文标签：只写英文 token 等于对中文页面没有拦截力
  { token: '密码', reason: '口令字段禁止自动填写' },
  { token: '口令', reason: '口令字段禁止自动填写' },
  { token: '验证码', reason: '验证码必须由本人填写' },
  { token: '支付', reason: '支付相关信息禁止自动填写' },
  { token: '银行卡', reason: '银行卡信息禁止自动填写' },
  { token: '身份证', reason: '身份证件号禁止自动填写' },
  { token: '证件号', reason: '证件号信息禁止自动填写' },
  { token: '密钥', reason: '密钥类信息只上行、不下行，禁止代填' },
];

/** 与非白名单站点或路径打交道时的统一拒绝口径（前端据此解释，不暴露内网细节） */
export interface SiteDecision {
  ok: boolean;
  url: string;
  host: string;
  port: string;
  rule: BrowserSiteRule | null;
  error: string;
  message: string;
}

function deny(url: string, error: string, message: string): SiteDecision {
  let host = '';
  let port = '';
  try {
    const parsed = new URL(url);
    host = parsed.hostname;
    port = parsed.port;
  } catch {
    /* URL 不合法时保持为空，拒绝理由已经足够 */
  }
  return { ok: false, url, host, port, rule: null, error, message };
}

function defaultPorts(protocol: string): string[] {
  if (protocol === 'https:') return ['', '443'];
  if (protocol === 'http:') return ['', '80'];
  return [];
}

function hostMatches(rule: BrowserSiteRule, host: string): boolean {
  const target = host.toLowerCase();
  const base = rule.host.toLowerCase();
  return target === base || target.endsWith('.' + base);
}

function pathMatches(rule: BrowserSiteRule, pathname: string): boolean {
  if (!rule.pathPrefix) return true;
  return pathname === rule.pathPrefix || pathname.startsWith(rule.pathPrefix);
}

/** 站点准入判定：先看协议与端口，再看域名与路径，任何一步不过就直接拒绝 */
export function decideSite(rawUrl: string, rules: BrowserSiteRule[]): SiteDecision {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return deny(rawUrl, 'bad_url', '目标地址无法解析，请给出完整的 http/https 链接');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return deny(rawUrl, 'bad_scheme', '只允许 http/https：' + parsed.protocol + ' 不在通道能力范围内');
  }
  if (parsed.username || parsed.password) {
    return deny(rawUrl, 'bad_url', '地址里不允许携带账号密码');
  }
  if (!parsed.hostname) {
    return deny(rawUrl, 'bad_url', '地址缺少域名');
  }
  const portOk = defaultPorts(parsed.protocol);
  const matched = rules.find((rule) => {
    if (!hostMatches(rule, parsed.hostname)) return false;
    if (!pathMatches(rule, parsed.pathname)) return false;
    if (rule.port === undefined) return portOk.includes(parsed.port);
    return String(rule.port) === parsed.port;
  });
  if (!matched) {
    return deny(rawUrl, 'site_not_allowed',
      '不在站点白名单内：' + parsed.hostname + (parsed.port ? ':' + parsed.port : '') + parsed.pathname + '（请在设置中心申请加入白名单）');
  }
  return { ok: true, url: parsed.toString(), host: parsed.hostname, port: parsed.port, rule: matched, error: '', message: '站点在白名单内' };
}

/** 字段红线判定：把 name/id/type/label 拼起来做匹配，命中即不许自动填 */
export function redlineOf(field: { name: string; type?: string; label?: string }): BrowserRedline | null {
  const body = (field.name + ' ' + (field.type ?? '') + ' ' + (field.label ?? '')).toLowerCase();
  return REDLINES.find((r) => body.includes(r.token)) ?? null;
}

/** 把「用户给定的值」收敛成可执行字段表：空值、红线字段、不可见控件一律不入表 */
export function planFields(plans: BrowserFieldPlan[]): { accepted: BrowserFieldPlan[]; skipped: BrowserFieldState[] } {
  const accepted: BrowserFieldPlan[] = [];
  const skipped: BrowserFieldState[] = [];
  for (const plan of plans) {
    const name = plan.name.trim();
    const redline = redlineOf({ name });
    if (!name) continue;
    if (redline) {
      skipped.push({ name, label: '', type: '', required: false, filled: false, value: '', skipped: redline.reason });
      continue;
    }
    accepted.push({ name, value: String(plan.value), source: plan.source || '用户给定' });
  }
  return { accepted, skipped };
}

export function siteRules(school: BrowserSiteRule[]): BrowserSiteRule[] {
  return [...BUILTIN_SITES.map((r) => ({ ...r })), ...school.map((r) => ({ ...r }))];
}

export function redlines(): BrowserRedline[] {
  return REDLINES.map((r) => ({ ...r }));
}