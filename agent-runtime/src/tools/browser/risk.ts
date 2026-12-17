/**
 * 风险判定共享层：提交类与敏感字段的判定只维护这一份。
 *
 * 为什么要抽出来：浏览器快照、语义定位、GUI 执行三处都要判「这是不是提交类控件」「这是不是敏感字段」。
 * 各自写一份正则，迟早会走偏——判定漂移一次，就是人工审批被绕过一次或口令被代填一次。
 * 所以这里给唯一口径，其余地方一律来取，不许再抄。
 */

/** 提交类关键词：命中即视为对外产生不可逆结果的动作（L3），必须走人工审批 */
export const SUBMIT_LIKE = /提交|申报|报名|确认|支付|下单|submit/i;

/** 值必须隐藏的字段名（中英文都覆盖：口令、验证码这类一旦代填就是安全事故） */
export const SENSITIVE_FIELD = /pass(word)?|pwd|captcha|otp|token|secret|验证码|口令|密码/i;

/** 节点级判定输入：网页元素本身（还没进快照） */
export interface RiskNode {
  name?: string;
  type?: string;
  tag?: string;
}

/** 控件级判定输入：快照里的一个句柄条目 */
export interface RiskEntry {
  name?: string;
  role?: string;
  note?: string;
}

/** 节点级敏感判定：类型是口令，或名字命中敏感词 */
export function isSensitive(node: RiskNode): boolean {
  if ((node.type ?? '').toLowerCase() === 'password') return true;
  return SENSITIVE_FIELD.test(node.name ?? '');
}

/** 控件级敏感判定：快照已标注敏感，或名字命中敏感词——代填一律拒绝 */
export function isSensitiveEntry(entry: RiskEntry): boolean {
  if (entry.note?.includes('敏感')) return true;
  return isSensitive({ name: entry.name, tag: entry.role, type: entry.role });
}

/** 控件级提交类判定：名字或角色命中提交类关键词 */
export function isSubmitLikeEntry(entry: RiskEntry): boolean {
  return SUBMIT_LIKE.test((entry.name ?? '') + ' ' + (entry.role ?? ''));
}
