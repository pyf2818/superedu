/**
 * GuiDriver 的真实实现：把「AXTree / 快照 + Ref」接到 CDP 上。
 *
 * 边界：
 *  - 只做 observe / act 两件事；预算、重复检测、审批都在 gui-loop 里，不在这里重复实现；
 *  - 观察优先用 CDP Accessibility.getFullAXTree（语义更准、可按 backendNodeId 定位），
 *    失败自动回退 DOM 快照；两种来源的 Ref 都是 gN-eM，模型侧没有两套语法；
 *  - 每次 act 前按 Ref 解析元素，Ref 失效直接 stale_handle，绝不猜一个「差不多的元素」；
 *  - 提交类动作执行后做回执三重校验，证据不足就如实返回 receipt_incomplete。
 */
import { collectAxNodes } from '../browser/axtree.ts';
import { buildSnapshot, collectSnapshot, resolveUid, type Snapshot } from '../browser/snapshot.ts';
import type { GuiActResult, GuiDriver, GuiObservation } from '../../core/gui-loop.ts';
import type { GuiAction } from './action-space.ts';
import { locateBySnapshot } from './locate.ts';
import { verifyReceipt, type ReceiptResult } from './receipt.ts';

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
        if (!/^https?:\/\//i.test(action.url ?? '')) return { ok: false, digest: '网址不合法，未导航', error: 'url_invalid' };
        await session.evalValue('(() => { location.href = ' + literal(action.url ?? '') + '; return true; })()', 8000);
        return { ok: true, digest: '打开 ' + action.url };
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
