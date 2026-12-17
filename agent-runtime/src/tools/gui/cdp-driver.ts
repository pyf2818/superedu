/**
 * GuiDriver 的真实实现：把「AXTree / 快照 + Ref」接到 CDP 上。
 *
 * 边界：
 *  - 只做 observe / act 两件事；预算、重复检测、审批都在 gui-loop 里，不在这里重复实现；
 *  - 观察优先用 CDP Accessibility.getFullAXTree（语义更准、可按 backendNodeId 定位），
 *    失败自动回退 DOM 快照；两种来源的 Ref 都是 gN-eM，模型侧没有两套语法；
 *  - 每次 act 前按 Ref 解析元素，Ref 失效直接 stale_handle，绝不猜一个「差不多的元素」；
 *  - 导航只认站点白名单：没有白名单就不给导航能力，白名单外一律 site_not_allowed；
 *  - 提交类控件只认 submit 动作（走人工审批）：click/type 命中就拒，不给绕审批的口子；
 *  - 敏感字段（口令/验证码/令牌）不论句柄还是语义，一律不代填；
 *  - 提交类动作执行后做回执三重校验，证据不足就如实返回 receipt_incomplete。
 */
import { collectAxNodes } from '../browser/axtree.ts';
import { buildSnapshot, collectSnapshot, resolveUid, riskOfEntry, type Snapshot } from '../browser/snapshot.ts';
import { isSensitiveEntry } from '../browser/risk.ts';
import { decideSite } from '../browser/policy.ts';
import type { GuiActResult, GuiDriver, GuiObservation } from '../../core/gui-loop.ts';
import type { GuiAction } from './action-space.ts';
import { locateBySnapshot } from './locate.ts';
import { verifyReceipt, type ReceiptResult } from './receipt.ts';
import type { BrowserSiteRule } from '../../../../packages/sdk/src/index.ts';

export interface CdpLike {
  evalValue<T>(expression: string, timeoutMs?: number): Promise<T>;
  /** 可选的 CDP 命令通道；没有它就退化为纯 DOM 快照（兼容老夹具与简化驱动） */
  send?(method: string, params?: Record<string, unknown>, timeoutMs?: number): Promise<unknown>;
}

const CLICK_JS = `(() => {
  const el = document.querySelector(SEL);
  if (!el) return { ok: false, error: 'element_gone' };
  el.scrollIntoView({ block: 'center' });
  if (el.disabled === true) return { ok: false, error: 'element_disabled' };
  el.click();
  return { ok: true, text: String(el.innerText || el.value || '').slice(0, 40) };
})()`;

const TYPE_JS = `(() => {
  const el = document.querySelector(SEL);
  if (!el) return { ok: false, error: 'element_gone' };
  el.focus();
  el.value = TEXT;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return { ok: true, text: String(el.value).slice(0, 40) };
})()`;

const READ_JS = `(() => String(document.body ? document.body.innerText : '').slice(0, 2000))()`;
const URL_JS = `(() => location.href)()`;

function literal(value: string): string {
  return JSON.stringify(value);
}

async function collect(session: CdpLike, generation: number, maxChars?: number): Promise<Snapshot> {
  if (session.send) {
    try {
      const nodes = await collectAxNodes({ send: session.send });
      if (nodes.length) return buildSnapshot(nodes, { generation, maxChars });
    } catch {
      // AXTree 不可用（CDP 版本旧、页面导航中）就回退 DOM，不中断任务
    }
  }
  return collectSnapshot(session, { generation, maxChars });
}

/** 用 backendNodeId 在页面里按对象引用执行：比 CSS 选择器更稳，页面改 class 也不影响 */
async function callByBackendNode<T>(
  session: CdpLike,
  backendNodeId: number,
  functionDeclaration: string,
  args: Array<{ value: unknown }> = [],
): Promise<T | null> {
  if (!session.send) return null;
  try {
    await session.send('DOM.enable', {});
    const resolved = await session.send('DOM.resolveNode', { backendNodeId });
    const objectId = (resolved as { object?: { objectId?: string } } | undefined)?.object?.objectId;
    if (!objectId) return null;
    const called = await session.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration,
      arguments: args,
      returnByValue: true,
      awaitPromise: true,
    });
    return ((called as { result?: { value?: T } } | undefined)?.result?.value ?? null) as T | null;
  } catch {
    return null;
  }
}

const AX_CLICK_FN = `function(el) {
  if (!el) return { ok: false, error: 'element_gone' };
  el.scrollIntoView({ block: 'center' });
  if (el.disabled === true) return { ok: false, error: 'element_disabled' };
  el.click();
  return { ok: true, text: String(el.innerText || el.value || '').slice(0, 40) };
}`;

const AX_TYPE_FN = `function(el, text) {
  if (!el) return { ok: false, error: 'element_gone' };
  el.focus();
  el.value = text;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return { ok: true, text: String(el.value).slice(0, 40) };
}`;

export interface CdpDriverOptions {
  startGeneration?: number;
  maxChars?: number;
  /** 提交后回执校验的期待关键词（如「报名成功」） */
  expectReceiptWords?: string[];
  /**
   * 站点白名单规则：navigate 只认名单内的站点。
   * 不给就等于没有准入能力——宁可不给导航，也不要无白名单地跳到任意站点（并在导航前硬拦）。
   */
  siteRules?: BrowserSiteRule[];
}

export function createCdpGuiDriver(
  session: CdpLike,
  opts: CdpDriverOptions = {},
): GuiDriver & { generation: number; lastReceipt?: ReceiptResult; lastSource?: 'axtree' | 'dom' } {
  let generation = opts.startGeneration ?? 0;
  let current: Snapshot | null = null;
  const driver = {
    generation,
    lastReceipt: undefined as ReceiptResult | undefined,
    lastSource: undefined as 'axtree' | 'dom' | undefined,
    async observe(): Promise<GuiObservation> {
      generation += 1;
      driver.generation = generation;
      current = await collect(session, generation, opts.maxChars);
      const source = current.entries[0]?.source === 'axtree' ? 'axtree' : 'dom';
      driver.lastSource = source;
      return { text: '[来源:' + (source === 'axtree' ? 'AXTree' : 'DOM') + ']\n' + current.text, generation };
    },
    async act(action: GuiAction): Promise<GuiActResult> {
      if (action.name === 'extract') {
        const text = await session.evalValue<string>(READ_JS, 8000);
        return { ok: true, digest: '读取页面文本 ' + String(text ?? '').length + ' 字' };
      }
      if (action.name === 'scroll') {
        const delta = /up/i.test(action.text ?? '') ? '-window.innerHeight' : 'window.innerHeight';
        await session.evalValue(`(() => { window.scrollBy(0, ${delta}); return true; })()`, 8000);
        return { ok: true, digest: '滚动一屏' };
      }
      if (action.name === 'navigate') {
        const url = action.url ?? '';
        if (!/^https?:\/\//i.test(url)) return { ok: false, digest: '网址不合法，未导航', error: 'url_invalid' };
        // 白名单是硬边界：没有规则就不给导航能力（宁可不给能力，也不要无白名单导航）
        if (!opts.siteRules || opts.siteRules.length === 0) {
          return { ok: false, digest: '未配置站点白名单，导航能力不可用', error: 'site_not_allowed' };
        }
        const decision = decideSite(url, opts.siteRules);
        if (!decision.ok) return { ok: false, digest: '不在站点白名单内：' + decision.host, error: 'site_not_allowed' };
        await session.evalValue('(() => { location.href = ' + literal(decision.url) + '; return true; })()', 8000);
        return { ok: true, digest: '打开 ' + decision.url };
      }
      const snapshot = current ?? await collect(session, generation, opts.maxChars);
      const intent = action.name === 'type' ? 'type' : 'click';
      let entry: Snapshot['entries'][number] | null = null;
      if (action.uid) {
        const resolved = resolveUid(snapshot, action.uid);
        if (!resolved.ok) return { ok: false, digest: 'Ref 不可用：' + resolved.error, error: resolved.error };
        entry = resolved.entry;
      } else {
        const located = locateBySnapshot(snapshot, { label: action.target ?? '', intent });
        if (!located.ok) {
          const hint = located.candidates.length ? ' 候选：' + located.candidates.map((c) => c.uid + ' ' + c.name).join('、') : '';
          return { ok: false, digest: located.message + hint, error: located.error };
        }
        entry = located.hit;
      }
      if (!entry) return { ok: false, digest: '定位失败：没有可用控件', error: 'no_entry' };
      const name = entry.name || entry.role;
      // 敏感字段（口令/验证码/令牌）一律不代填：句柄路径也必须拦，不能只靠语义定位那一层
      if (action.name === 'type' && isSensitiveEntry(entry)) {
        return { ok: false, digest: '目标是敏感字段（口令/验证码/令牌类），按红线不代填', error: 'sensitive' };
      }
      // 提交类控件只能走 submit 动作（带人工审批）：click/type 按 L2 放行就是绕过审批
      if (action.name === 'click' || action.name === 'type') {
        const risk = riskOfEntry(entry, action.name);
        if (risk.level === 'L3') {
          return { ok: false, digest: '「' + name + '」是提交类控件，不能用 ' + action.name + ' 绕过人工审批，请改用 submit 动作', error: 'needs_approval_submit' };
        }
      }
      const urlBefore = await session.evalValue<string>(URL_JS, 5000).catch(() => '');
      const textBefore = await session.evalValue<string>(READ_JS, 5000).catch(() => '');

      // 优先按 AXTree 的 backendNodeId 直接寻址；失败才用兼容路径（CSS 选择器）
      let out: { ok: boolean; error?: string; text?: string } | null = null;
      if (entry.backendNodeId) {
        out = await callByBackendNode<{ ok: boolean; error?: string; text?: string }>(
          session,
          entry.backendNodeId,
          action.name === 'type' ? AX_TYPE_FN : AX_CLICK_FN,
          action.name === 'type' ? [{ value: action.text ?? '' }] : [],
        );
      }
      if (!out) {
        const selector = literal(entry.selector);
        if (action.name === 'type') {
          out = await session.evalValue<{ ok: boolean; error?: string }>(TYPE_JS.replace('SEL', selector).replace('TEXT', literal(action.text ?? '')), 8000);
        } else {
          out = await session.evalValue<{ ok: boolean; error?: string; text?: string }>(CLICK_JS.replace('SEL', selector), 10000);
        }
      }
      if (!out?.ok) return { ok: false, digest: '操作失败：' + (out?.error ?? '未知'), error: out?.error };

      if (action.name === 'submit') {
        const urlAfter = await session.evalValue<string>(URL_JS, 5000).catch(() => '');
        const textAfter = await session.evalValue<string>(READ_JS, 5000).catch(() => '');
        const receipt = verifyReceipt({
          urlBefore, urlAfter, textBefore, textAfter,
          screenshot: null, // 截图证据由 run-gui 统一落盘，这里只判 URL 与文本两重
          expectKeywords: opts.expectReceiptWords,
        });
        driver.lastReceipt = receipt;
        if (!receipt.ok) {
          return { ok: false, digest: '已点击「' + name + '」但' + receipt.message, error: receipt.code };
        }
        return { ok: true, digest: '已提交「' + name + '」，' + receipt.message };
      }
      return { ok: true, digest: '已' + (action.name === 'type' ? '键入到' : '点击') + '「' + name + '」' };
    },
  };
  return driver;
}
