/**
 * 页面侧脚本：读表单、填字段、回读、提交、取回执页。
 * 全部用一次性求值完成，不留常驻监听——每步结果都能被单独核对。
 */

export interface RawField {
  name: string;
  id: string;
  type: string;
  label: string;
  required: boolean;
  value: string;
  disabled: boolean;
}

export interface RawForm {
  url: string;
  title: string;
  ready: boolean;
  fields: RawField[];
  submits: Array<{ id: string; text: string }>;
}

/** 读表单：字段名、类型、标签、当前值都从真实 DOM 取，不靠模型猜 */
export const READ_FORM_SCRIPT = `(() => {
  const labelOf = (el) => {
    const id = el.getAttribute('id');
    if (id) { const lab = document.querySelector('label[for="' + CSS.escape(id) + '"]'); if (lab) return lab.textContent.trim(); }
    const wrap = el.closest('label'); if (wrap) return wrap.textContent.trim();
    return el.getAttribute('aria-label') || el.getAttribute('placeholder') || '';
  };
  const typeOf = (el) => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'select') return 'select';
    if (tag === 'textarea') return 'textarea';
    return (el.getAttribute('type') || 'text').toLowerCase();
  };
  const fields = [];
  for (const el of document.querySelectorAll('input, select, textarea')) {
    const type = typeOf(el);
    if (['submit', 'button', 'reset', 'image', 'hidden'].includes(type)) continue;
    fields.push({
      name: el.getAttribute('name') || el.getAttribute('id') || '',
      id: el.getAttribute('id') || '',
      type,
      label: labelOf(el),
      required: el.hasAttribute('required'),
      value: String(el.value ?? ''),
      disabled: Boolean(el.disabled),
    });
  }
  const submits = [];
  for (const el of document.querySelectorAll('button, input[type="submit"]')) {
    const tag = el.tagName.toLowerCase();
    const type = tag === 'input' ? 'submit' : (el.getAttribute('type') || 'submit').toLowerCase();
    if (type !== 'submit' && tag === 'input') continue;
    submits.push({ id: el.getAttribute('id') || '', text: (el.textContent || el.value || '').trim() });
  }
  return {
    url: location.href, title: document.title,
    ready: document.readyState === 'complete' && fields.length > 0, fields, submits,
  };
})()`;

/** 填字段：按 name/id 定位，写入后派发 input + change，让页面自己的校验逻辑看到变化 */
export function fillScript(values: Array<{ name: string; value: string }>): string {
  const payload = JSON.stringify(values);
  return `(() => {
  const values = ${payload};
  const found = (name) => {
    const byName = document.querySelector('[name="' + CSS.escape(name) + '"]');
    if (byName) return byName;
    return document.querySelector('#' + CSS.escape(name));
  };
  const filled = []; const missing = []; const failed = [];
  for (const item of values) {
    const el = found(item.name);
    if (!el) { missing.push(item.name); continue; }
    try {
      if (el.tagName.toLowerCase() === 'select') {
        const opts = Array.from(el.options);
        const hit = opts.find((o) => o.value === item.value || o.textContent.trim() === item.value);
        if (!hit) { failed.push(item.name + '（页面选项无匹配）'); continue; }
        el.value = hit.value;
      } else {
        el.value = item.value;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      filled.push(item.name);
    } catch (err) { failed.push(item.name + '（' + String(err && err.message || err).slice(0, 40) + '）'); }
  }
  return { filled, missing, failed };
})()`;
}

/** 回读：把页面当前真实值读回来，作为「到底填进去了什么」的唯一依据 */
export function readbackScript(names: string[]): string {
  return `(() => {
  const names = ${JSON.stringify(names)};
  const out = {};
  for (const name of names) {
    const el = document.querySelector('[name="' + CSS.escape(name) + '"]') || document.querySelector('#' + CSS.escape(name));
    out[name] = el ? String(el.value ?? '') : null;
  }
  return out;
})()`;
}

/** 提交：优先点真实提交控件；没有控件才回退到 form.requestSubmit，并如实记录用了哪种 */
export const SUBMIT_SCRIPT = `(() => {
  const words = ['提交', '确认提交', '报名', '申报', '保存', 'submit'];
  const candidates = Array.from(document.querySelectorAll('button, input[type="submit"]'));
  const pick = candidates.find((el) => words.some((w) => ((el.textContent || el.value || '').toLowerCase().includes(w.toLowerCase()))) )
    || candidates.find((el) => (el.getAttribute('type') || '').toLowerCase() === 'submit');
  if (!pick) {
    const form = document.querySelector('form');
    if (form && typeof form.requestSubmit === 'function') { form.requestSubmit(); return { method: 'requestSubmit', text: '(无提交控件，回退表单提交)' }; }
    return { method: 'none', text: '' };
  }
  pick.click();
  return { method: 'click', text: (pick.textContent || pick.value || '').trim() };
})()`;

export interface RawPage { url: string; title: string; text: string; html: string }

/** 取回执页全文（用于受理号解析与页面哈希留档） */
export const PAGE_SCRIPT = `(() => ({
  url: location.href,
  title: document.title,
  text: document.body ? document.body.innerText : '',
  html: document.documentElement.outerHTML,
}))()`;