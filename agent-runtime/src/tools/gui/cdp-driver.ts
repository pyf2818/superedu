/**
 * GuiDriver 的真实实现：把「快照 + 句柄」接到 CDP 上。
 *
 * 边界：
 *  - 只做 observe / act 两件事；预算、重复检测、审批都在 gui-loop 里，不在这里重复实现；
 *  - 每次 act 前按句柄解析元素，句柄失效直接返回 stale_handle（绝不「按名字猜一个差不多的元素」）；
 *  - 只支持 http/https 导航；不注入脚本库、不改页面全局。
 */
import { collectSnapshot, resolveUid } from '../browser/snapshot.ts';
import type { GuiActResult, GuiDriver, GuiObservation } from '../../core/gui-loop.ts';
import type { GuiAction } from './action-space.ts';
import { locateBySnapshot } from './locate.ts';

export interface CdpLike {
  evalValue<T>(expression: string, timeoutMs?: number): Promise<T>;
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

/** 把 CSS 选择器与文本安全地嵌进表达式（JSON 字符串化，避免引号与注入） */
function literal(value: string): string {
  return JSON.stringify(value);
}

export function createCdpGuiDriver(session: CdpLike, opts: { startGeneration?: number; maxChars?: number } = {}): GuiDriver & { generation: number } {
  let generation = opts.startGeneration ?? 0;
  const driver = {
    generation,
    async observe(): Promise<GuiObservation> {
      generation += 1;
      driver.generation = generation;
      const snap = await collectSnapshot(session, { generation, maxChars: opts.maxChars });
      return { text: snap.text, generation };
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
      // 其余动作都落在具体控件上：优先用句柄（精确），没给句柄就按语义定位（抗改版）
      const snapshot = await collectSnapshot(session, { generation, maxChars: opts.maxChars });
      const intent = action.name === 'type' ? 'type' : 'click';
      let entry: { uid: string; name: string; role: string; selector: string } | null = null;
      if (action.uid) {
        const resolved = resolveUid(snapshot, action.uid);
        if (!resolved.ok) return { ok: false, digest: '句柄不可用：' + resolved.error, error: resolved.error };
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
      const selector = literal(entry.selector);
      const entryName = entry.name || entry.role;
      if (action.name === 'type') {
        const out = await session.evalValue<{ ok: boolean; error?: string }>(
          TYPE_JS.replace('SEL', selector).replace('TEXT', literal(action.text ?? '')),
          8000,
        );
        return out?.ok ? { ok: true, digest: '已键入到「' + entryName + '」' } : { ok: false, digest: '键入失败：' + (out?.error ?? '未知'), error: out?.error };
      }
      const out = await session.evalValue<{ ok: boolean; error?: string; text?: string }>(CLICK_JS.replace('SEL', selector), 10000);
      if (!out?.ok) return { ok: false, digest: '点击失败：' + (out?.error ?? '未知'), error: out?.error };
      return { ok: true, digest: '已点击「' + entryName + '」' + (action.name === 'submit' ? '（人工已确认的提交）' : '') };
    },
  };
  return driver;
}