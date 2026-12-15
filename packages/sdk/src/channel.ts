/**
 * 真实执行通道契约（P0-2）：浏览器通道的状态、站点准入、填报回读、回执证据都在这里定义一次。
 * 约定：通道只报告「真实发生了什么」，不报告「打算做什么」；没有证据的动作一律视为没发生。
 */

/** 通道可用性：ready 表示本机确有可驱动的浏览器；browser_missing 表示如实报告不可用，而不是假装成功 */
export type BrowserChannelState = 'ready' | 'browser_missing';

export interface BrowserSiteRule {
  id: string;
  label: string;
  /** 域名：与 host 相等或为其子域才算命中 */
  host: string;
  /** 端口：不填表示只允许该协议的默认端口 */
  port?: number;
  /** 路径前缀：不填表示该站点整站；填了则只在匹配前缀下允许操作 */
  pathPrefix?: string;
  note: string;
  source: 'builtin' | 'school';
}

/** 永久禁止自动填写的字段类别：命中即跳过，并如实登记跳过原因 */
export interface BrowserRedline {
  token: string;
  reason: string;
}

export interface BrowserChannelStatus {
  state: BrowserChannelState;
  backend: 'local-cdp';
  /** 真实探测到的浏览器（如 Microsoft Edge 158.0.4370.61），未探测到为空串 */
  browser: string;
  engine: 'msedge' | 'chrome' | 'custom' | 'none';
  profile: string;
  evidenceDir: string;
  sites: BrowserSiteRule[];
  redlines: BrowserRedline[];
  note: string;
}

/** 用户给定的一条待填字段：值从哪来必须写清楚，模型不得自行编造来源 */
export interface BrowserFieldPlan {
  name: string;
  value: string;
  source: string;
}

export interface BrowserFieldState {
  name: string;
  label: string;
  type: string;
  required: boolean;
  /** 是否真的写进了页面 */
  filled: boolean;
  /** 填完后从页面读回的实际值（不是我们以为填了什么） */
  value: string;
  /** 被跳过时的原因（命中红线、页面上找不到该字段等） */
  skipped: string;
}

export interface BrowserReadback {
  name: string;
  expected: string;
  actual: string;
  match: boolean;
}

export interface BrowserEvidence {
  kind: 'html' | 'text' | 'screenshot';
  file: string;
  sha256: string;
  bytes: number;
}

export interface BrowserReceiptCheck {
  name: string;
  ok: boolean;
  detail: string;
}

/** 回执：提交是否真的被对方受理，用受理号 + 页面哈希 + 回读比对说话 */
export interface BrowserReceipt {
  verified: boolean;
  code: string;
  url: string;
  title: string;
  pageHash: string;
  readback: BrowserReadback[];
  checks: BrowserReceiptCheck[];
  capturedAt: string;
}

export interface BrowserRunStep {
  index: number;
  action: string;
  detail: string;
  status: 'ok' | 'skipped' | 'failed';
}

export interface BrowserRunReport {
  runId: string;
  planId: string;
  goal: string;
  site: string;
  url: string;
  submitted: boolean;
  fields: BrowserFieldState[];
  receipt: BrowserReceipt | null;
  evidence: BrowserEvidence[];
  steps: BrowserRunStep[];
  actor: string;
  startedAt: string;
  endedAt: string;
  note: string;
}

export interface BrowserRunSummary {
  runId: string;
  goal: string;
  url: string;
  submitted: boolean;
  receiptCode: string;
  verified: boolean;
  actor: string;
  at: string;
}

/** 填报计划：先出计划给定字段与目标站点，人工确认后带着计划指纹才允许提交 */
export interface BrowserFillPlan {
  planId: string;
  url: string;
  goal: string;
  site: string;
  fields: BrowserFieldPlan[];
  planHash: string;
  createdAt: string;
  note: string;
}

export interface BrowserPlanCreated {
  plan: BrowserFillPlan;
  confirmHint: string;
}

export interface BrowserRunAccepted {
  ok: boolean;
  report: BrowserRunReport | null;
  error: string;
  message: string;
}// ── 电脑控制通道（M22）：授权在服务端、执行在教师机代理，一次授权只换一次动作 ──

export type ComputerChannelState = 'ready' | 'agent_missing' | 'agent_error' | 'agent_stopped';

export type ComputerInputKind = 'move' | 'click' | 'type' | 'key' | 'wheel';

/** 一条键鼠动作：坐标是屏幕像素；text 走 Unicode 注入，key 只接受白名单单键 */
export interface ComputerInputAction {
  kind: ComputerInputKind;
  x?: number;
  y?: number;
  text?: string;
  key?: string;
  button?: 'left' | 'right';
  amount?: number;
}

export interface ComputerChannelStatus {
  state: ComputerChannelState;
  url: string;
  /** 本机代理当前是否具备键鼠注入能力（非 Windows 为 false） */
  input: boolean;
  stopped: boolean;
  foreground: string;
  foregroundHwnd?: number;
  allowKinds: ComputerInputKind[];
  /** 永久禁止的系统级热键，界面要原样展示，不能藏起来 */
  blockedKeys: string[];
  message: string;
  note?: string;
}

export interface ComputerPendingAction {
  id: string;
  action: ComputerInputAction;
  /** 授权时锁定的目标窗口标题；执行时前台不符就在代理侧中止 */
  expectTitle: string;
  /** 动作指纹：确认执行时必须原样带回，改一个坐标就不认 */
  fingerprint: string;
  actor: string;
  createdAt: number;
  expiresAt: number;
  usedAt?: number;
  outcome?: string;
}

export interface ComputerAuthorizedAction {
  pending: ComputerPendingAction;
  confirmHint: string;
}

export interface ComputerAgentReply {
  ok?: boolean;
  detail?: string;
  message?: string;
  error?: string;
  foreground?: string;
  evidence?: { path?: string; bytes?: number; size?: string };
  stopped?: boolean;
}

export interface ComputerRunResult {
  ok: boolean;
  code: string;
  message: string;
  pending: ComputerPendingAction;
  agent: ComputerAgentReply | null;
}

export interface ComputerStopResult {
  ok: boolean;
  message: string;
  stopped: boolean;
}

// ── 计划级整份授权（M36）：一次批准覆盖整份清单，但按序执行、逐项核验 ──

export interface ComputerPlanStep {
  id: string;
  title: string;
  action: ComputerInputAction;
  expectTitle: string;
  expectHwnd?: number;
  fingerprint: string;
}

export interface ComputerPlanGrant {
  id: string;
  actor: string;
  goal: string;
  steps: ComputerPlanStep[];
  fingerprint: string;
  createdAt: number;
  expiresAt: number;
  status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled' | 'expired';
  usedStepIds: string[];
  cursor: number;
  reason: string;
}

export interface ComputerPlanAuthorized {
  grant: ComputerPlanGrant;
  confirmHint: string;
}

export interface ComputerPlanRunResult {
  ok: boolean;
  code: string;
  message: string;
  grant: ComputerPlanGrant | null;
  agent: Record<string, unknown> | null;
}