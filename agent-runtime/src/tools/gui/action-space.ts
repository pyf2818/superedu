/**
 * 动作空间（G2 前置）：把「能做什么」写成一张表，提示词由这张表生成，校验也由这张表说了算。
 * 抄的是 Midscene 的声明式动作空间 + Stagehand 的 act/observe/extract 三原语。
 *
 * 好处很实在：新增一个动作只改一处，模型看到的能力、参数校验、风险分级不会三处走偏。
 */
import type { RiskLevel } from '../../../../packages/sdk/src/index.ts';

export type GuiActionName = 'click' | 'type' | 'scroll' | 'navigate' | 'extract' | 'ask_human' | 'submit' | 'finish';

export interface GuiActionSpec {
  name: GuiActionName;
  args: string;
  description: string;
  risk: RiskLevel;
  /** 是否必须人工确认后才能执行（L3 一律 true，不可被模型绕过） */
  requiresApproval: boolean;
}

export interface GuiAction {
  name: GuiActionName;
  /** 精确句柄；与 target 二选一 */
  uid?: string;
  /** 语义目标（如「姓名」「报名表提交」）：由 G3 定位层落到句柄，页面改版仍能命中 */
  target?: string;
  text?: string;
  url?: string;
  reason?: string;
}

export const GUI_ACTIONS: GuiActionSpec[] = [
  { name: 'click', args: 'uid 或 target', description: '点击控件：给 uid 直接点，或给 target 用页面文案描述（更抗改版）', risk: 'L2', requiresApproval: false },
  { name: 'type', args: 'uid 或 target, text', description: '在输入框键入文本：给 uid 或给 target 描述（如「姓名」）', risk: 'L2', requiresApproval: false },
  { name: 'scroll', args: 'text', description: '滚动页面（up / down），用于看到更多元素', risk: 'L0', requiresApproval: false },
  { name: 'navigate', args: 'url', description: '打开白名单内的网址', risk: 'L2', requiresApproval: false },
  { name: 'extract', args: 'uid?', description: '读取当前页面的可见文本（不点击）', risk: 'L0', requiresApproval: false },
  { name: 'ask_human', args: 'reason', description: '需要人确认或补充信息时提问，然后停下', risk: 'L0', requiresApproval: false },
  { name: 'submit', args: 'uid 或 target', description: '提交表单（对外产生结果，必须人工确认）', risk: 'L3', requiresApproval: true },
  { name: 'finish', args: 'reason', description: '目标已达成，结束并给出结论', risk: 'L0', requiresApproval: false },
];

const BY_NAME = new Map(GUI_ACTIONS.map((a) => [a.name, a]));

export function specOf(name: string): GuiActionSpec | undefined {
  return BY_NAME.get(name as GuiActionName);
}

/** 系统提示里的动作清单：直接由表生成，模型看到的就是可执行的 */
export function actionPrompt(): string {
  const lines = GUI_ACTIONS.map((a) => '- ' + a.name + '（参数：' + a.args + '，风险 ' + a.risk + '）：' + a.description);
  return [
    '你每次只能选择一个动作，动作空间如下：',
    ...lines,
    '规则：控件可以给句柄（形如 g3-e2），也可以给 target 文案（如 "姓名"、"报名表提交"）；文案会按语义定位，定位失败或命中多个会返回 no_match / ambiguous；',
    '句柄失效会返回 stale_handle，请重新观察后再决定；敏感字段（口令/验证码）一律不代填，定位到也会被拒；',
    '提交类控件（提交/申报/报名/确认/支付）不能用 click 绕过人工确认，必须用 submit 动作；click 命中会被拒（needs_approval_submit）；',
    'navigate 只认白名单内的网址，白名单外会被拒（site_not_allowed）；',
    'L3 动作会被拦截并要求人工确认，不要试图绕过；拿到结果再决定下一步，不要臆测页面内容。',
  ].join('\n');
}

export type ValidateResult = { ok: true; action: GuiAction } | { ok: false; error: string };

/** 参数校验：宁严不宽，缺参数直接打回，不猜用户意图 */
export function validateAction(raw: unknown): ValidateResult {
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: 'action_not_object' };
  const rec = raw as Record<string, unknown>;
  const name = String(rec.name ?? '').trim();
  const spec = specOf(name);
  if (!spec) return { ok: false, error: 'unknown_action:' + name };
  const action: GuiAction = { name: spec.name, reason: rec.reason ? String(rec.reason).slice(0, 200) : undefined };
  if (spec.args.includes('uid')) {
    const uid = String(rec.uid ?? '').trim();
    const target = String(rec.target ?? '').trim();
    if (!uid && !target) return { ok: false, error: 'uid_or_target_required:' + spec.name };
    if (uid && !/^g\d+-e\d+$/.test(uid)) return { ok: false, error: 'uid_format:' + uid };
    if (uid) action.uid = uid;
    if (target) action.target = target.slice(0, 60);
  }
  if (spec.args.includes('text')) {
    const text = String(rec.text ?? '');
    if (!text.trim()) return { ok: false, error: 'text_required:' + spec.name };
    action.text = text.slice(0, 500);
  }
  if (spec.args.includes('url')) {
    const url = String(rec.url ?? '').trim();
    if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'url_invalid' };
    action.url = url;
  }
  return { ok: true, action };
}

/** 动作指纹：用于重复检测（同一动作连做两遍通常意味着模型卡住了） */
export function actionSignature(action: GuiAction): string {
  return [action.name, action.uid ?? '', action.target ?? '', action.text ?? '', action.url ?? ''].join('|');
}