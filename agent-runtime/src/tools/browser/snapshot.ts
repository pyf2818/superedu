/**
 * 观察序列化（G1）：把网页变成「一段可读文本 + 一组句柄」，而不是把 raw HTML 丢给模型。
 *
 * 为什么要这一层（抄的是 Midscene / chrome-devtools-mcp 的做法）：
 *  - 模型看 HTML 会淹死在 markup 里，看选择器又学不会「哪个是提交按钮」；
 *  - 于是：每个可交互元素给一个短句柄 `e12`，文本里只出现 `[e12] button "提交"`，
 *    模型只需说「点 e12」，定位与执行分离；
 *  - 句柄带代次（generation）：页面一变，上一轮的 e12 就作废，返回 `stale_handle` 而不是点到错的地方。
 *
 * 安全口径：口令/验证码/令牌类字段的**值永不进入快照**，只留 `[已隐藏]`；
 * 隐藏元素（display:none / visibility:hidden / 尺寸为 0）不进快照，避免模型去点看不见的东西。
 */
import type { RiskLevel } from '../../../../packages/sdk/src/index.ts';

export interface RawNode {
  tag: string;
  role?: string;
  name?: string;
  value?: string;
  type?: string;
  selector: string;
  visible?: boolean;
  disabled?: boolean;
  frame?: string;
  /** AXTree 节点对应的 CDP backendNodeId：有它就能直接按 Ref 定位，不依赖 CSS 选择器 */
  backendNodeId?: number;
  source?: 'axtree' | 'dom';
}

export interface SnapshotEntry {
  uid: string;
  role: string;
  name: string;
  selector: string;
  note?: string;
  frame?: string;
  backendNodeId?: number;
  source?: 'axtree' | 'dom';
}

export interface Snapshot {
  generation: number;
  text: string;
  entries: SnapshotEntry[];
  chars: number;
  truncated: boolean;
  droppedHidden: number;
}

/** 值必须隐藏的字段名（中英文都覆盖：口令、验证码这类一旦代填就是安全事故） */
export const SENSITIVE_FIELD = /pass(word)?|pwd|captcha|otp|token|secret|验证码|口令|密码/i;

const ROLE_BY_TAG: Record<string, string> = {
  button: 'button', a: 'link', input: 'input', select: 'select', textarea: 'textarea',
  h1: 'heading', h2: 'heading', h3: 'heading', label: 'label', form: 'form',
  table: 'table', tr: 'row', td: 'cell', li: 'listitem', img: 'image',
};

export function isSensitive(node: Pick<RawNode, 'name' | 'type' | 'tag'>): boolean {
  if ((node.type ?? '').toLowerCase() === 'password') return true;
  return SENSITIVE_FIELD.test(node.name ?? '');
}

function roleOf(node: RawNode): string {
  return (node.role ?? ROLE_BY_TAG[node.tag.toLowerCase()] ?? 'text').toLowerCase();
}

function labelOf(node: RawNode): string {
  const name = (node.name ?? '').replace(/\s+/g, ' ').trim();
  if (!name) return '';
  return '"' + name.slice(0, 60) + '"';
}

export interface BuildOptions {
  generation: number;
  maxChars?: number;
  /** 是否把值也写进文本（默认写，除非敏感） */
  withValues?: boolean;
}

export function buildSnapshot(nodes: RawNode[], opts: BuildOptions): Snapshot {
  const maxChars = opts.maxChars ?? 6000;
  const entries: SnapshotEntry[] = [];
  const lines: string[] = [];
  let droppedHidden = 0;
  let chars = 0;
  let truncated = false;

  for (const node of nodes) {
    if (node.visible === false) {
      droppedHidden += 1;
      continue;
    }
    const uid = 'g' + opts.generation + '-e' + (entries.length + 1);
    const role = roleOf(node);
    const hidden = isSensitive(node);
    // 双保险：敏感字段即便页面把值塞进 name（无 label 的密码框就会这样），也不允许进入快照
    const rawName = (node.name ?? '').trim();
    const safeName = hidden && node.value && rawName === String(node.value).trim() ? '' : rawName;
    const name = labelOf({ ...node, name: safeName });
    const value = node.value && opts.withValues !== false && !hidden ? ' = "' + node.value.slice(0, 40) + '"' : hidden && node.value ? ' = [已隐藏]' : '';
    const flags = (node.disabled ? ' {disabled}' : '') + (node.frame ? ' {frame:' + node.frame.slice(0, 20) + '}' : '');
    const line = '[' + uid + '] ' + role + (name ? ' ' + name : '') + value + flags;

    if (chars + line.length + 1 > maxChars) {
      truncated = true;
      break;
    }
    chars += line.length + 1;
    lines.push(line);
    entries.push({
      uid, role, name: name.replace(/^"|"$/g, ''), selector: node.selector, frame: node.frame,
      ...(node.backendNodeId !== undefined ? { backendNodeId: node.backendNodeId } : {}),
      ...(node.source ? { source: node.source } : {}),
      note: hidden ? '敏感字段：值不进入快照' : undefined,
    });
  }

  if (truncated) lines.push('…（快照已截断，' + (nodes.length - entries.length - droppedHidden) + ' 个元素未展示；需要时请缩小范围或先筛选）');

  return { generation: opts.generation, text: lines.join('\n'), entries, chars, truncated, droppedHidden };
}

export type ResolveResult = { ok: true; entry: SnapshotEntry } | { ok: false; error: 'stale_handle' | 'unknown_handle' };

/** 句柄寻址：代次不符一律 stale，绝不允许「同名就当同一个元素」 */
export function resolveUid(snapshot: Snapshot, uid: string): ResolveResult {
  const entry = snapshot.entries.find((e) => e.uid === uid);
  if (entry) return { ok: true, entry };
  const generation = /^g(\d+)-/.exec(uid ?? '')?.[1];
  if (generation && Number(generation) !== snapshot.generation) return { ok: false, error: 'stale_handle' };
  return { ok: false, error: 'unknown_handle' };
}

/** 风险分级的输入：动作语义 + 目标元素角色（提交按钮比普通按钮危险） */
export function riskOfEntry(entry: SnapshotEntry, intent: 'click' | 'type' | 'read'): { level: RiskLevel; reason: string } {
  if (intent === 'read') return { level: 'L0', reason: '只读取元素文本' };
  const text = entry.name + ' ' + entry.role;
  if (/提交|申报|报名|确认|支付|下单|submit/i.test(text)) return { level: 'L3', reason: '提交类控件，对外产生不可逆结果' };
  return { level: 'L2', reason: '本机输入动作（点击/键入）' };
}

/** 采集脚本：在页面里跑，只产出 RawNode[]，不做任何点击 */
const COLLECT_SCRIPT = `(() => {
  const out = [];
  const sel = (el) => {
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && parts.length < 6) {
      let part = node.tagName.toLowerCase();
      const parent = node.parentElement;
      if (parent) {
        const same = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
        if (same.length > 1) part += ':nth-of-type(' + (same.indexOf(node) + 1) + ')';
      }
      parts.unshift(part);
      node = parent;
    }
    return parts.join(' > ');
  };
  const walk = (root, frameLabel) => {
    const all = root.querySelectorAll('*');
    for (const el of all) {
      const tag = el.tagName.toLowerCase();
      const interactive = ['button','a','input','select','textarea','label','summary'].includes(tag);
      const hasRole = el.hasAttribute('role');
      const hasAria = el.hasAttribute('aria-label');
      if (!interactive && !hasRole && !hasAria) continue;
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const visible = style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0 && rect.width > 0 && rect.height > 0;
      const name = el.getAttribute('aria-label') || el.getAttribute('placeholder') || '';
      const labelText = !name && ['input', 'textarea', 'select'].includes(tag)
        ? (el.type === 'submit' || el.type === 'button' ? String(el.value ?? '') : '')
        : (!name ? el.innerText : '');
      const shown = String(name || labelText || '').trim().slice(0, 80);
      out.push({
        tag,
        role: el.getAttribute('role') || undefined,
        name: shown,
        value: 'value' in el ? String(el.value ?? '') : undefined,
        type: el.getAttribute('type') || undefined,
        selector: sel(el),
        visible,
        disabled: el.disabled === true || el.getAttribute('aria-disabled') === 'true',
        frame: frameLabel || undefined,
      });
    }
    for (const iframe of root.querySelectorAll('iframe')) {
      try { if (iframe.contentDocument) walk(iframe.contentDocument, 'iframe:' + (iframe.getAttribute('src') || '').slice(0, 40)); } catch { /* 跨域读不到就跳过 */ }
    }
  };
  walk(document, undefined);
  return out;
})()`;

/** 采集前等页面就绪：导航中拿到的是 about:blank，拍出来的「空快照」会误导模型 */
async function waitPageReady(
  session: { evalValue<T>(expression: string, timeoutMs?: number): Promise<T> },
  timeoutMs = 8000,
): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const state = await session.evalValue<string>('document.readyState', 2000);
      const hasContent = await session.evalValue<boolean>('!!document.body && document.body.childElementCount > 0', 2000);
      if (state === 'complete' && hasContent) return;
    } catch {
      // 导航过程中执行上下文会被销毁，等下一轮
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
}

/** 采集：只读 DOM，不动页面；CDP 不可用时抛错，由上层如实报告 */
export async function collectSnapshot(
  session: { evalValue<T>(expression: string, timeoutMs?: number): Promise<T> },
  opts: { generation: number; maxChars?: number },
): Promise<Snapshot> {
  await waitPageReady(session);
  const nodes = await session.evalValue<RawNode[]>(COLLECT_SCRIPT, 15000);
  if (!Array.isArray(nodes)) throw new Error('页面快照采集失败：返回结构不是数组');
  return buildSnapshot(nodes, opts);
}