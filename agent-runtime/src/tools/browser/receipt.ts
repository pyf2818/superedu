/**
 * 回执校验：提交之后「到底成没成」不能靠模型自述，只能靠三样东西——
 * 受理号、离开填报页的事实、以及回执页与提交内容的比对（全部留哈希）。
 */
import { createHash } from 'node:crypto';
import type { BrowserReadback, BrowserReceipt, BrowserReceiptCheck } from '../../../../packages/sdk/src/index.ts';

export function sha256Of(input: string | Uint8Array): string {
  return createHash('sha256').update(input).digest('hex');
}

/** 受理号抽取：先认带标签的写法，再退到「大写字母 + 数字」的编号写法 */
const LABELED: RegExp[] = [
  /(?:受理号|回执号|流水号|申请编号|报名号|凭证号|单号)[:：]?\s*([A-Za-z0-9][A-Za-z0-9-]{3,})/,
  /(?:编号|序号)[:：]?\s*([A-Z]{2,4}-\d{4,}[A-Za-z0-9-]*)/,
];
const GENERIC = /[A-Z]{2,5}-\d{4,}[A-Za-z0-9-]*/;

/** 失败信号：只有明确的失败措辞才算失败，避免把「校验通过」这类正常文案误判 */
const FAILURE = ['提交失败', '报名失败', '填报失败', '操作失败', '保存失败', '请重新提交', 'error occurred', 'network error'];

export function extractReceiptCode(text: string): string {
  for (const re of LABELED) {
    const hit = re.exec(text);
    if (hit?.[1]) return hit[1];
  }
  const generic = GENERIC.exec(text);
  return generic?.[0] ?? '';
}

export interface ReceiptInput {
  text: string;
  url: string;
  title: string;
  formUrl: string;
  expected: Array<{ name: string; value: string }>;
  capturedAt: string;
}

/** 逐项比对：每一条都写成可复核的结论，而不是一句「提交成功」 */
export function verifyReceipt(input: ReceiptInput): BrowserReceipt {
  const checks: BrowserReceiptCheck[] = [];
  const code = extractReceiptCode(input.text);
  checks.push({
    name: '回执页出现可解析的受理号',
    ok: code !== '',
    detail: code ? '受理号 ' + code : '回执页未出现可识别的受理号/编号',
  });

  const leftForm = input.url !== input.formUrl;
  checks.push({
    name: '已离开填报页（提交动作真实发生）',
    ok: leftForm,
    detail: leftForm ? '当前页 ' + input.url : '仍停留在填报页 ' + input.url,
  });

  const failure = FAILURE.filter((w) => input.text.includes(w));
  checks.push({
    name: '回执页无失败信号',
    ok: failure.length === 0,
    detail: failure.length ? '出现失败措辞：' + failure.join('、') : '未见失败措辞',
  });

  const wanted = input.expected.filter((f) => f.value !== '');
  const readback: BrowserReadback[] = wanted.map((f) => {
    const actual = input.text.includes(f.value) ? f.value : '';
    return { name: f.name, expected: f.value, actual, match: actual !== '' };
  });
  const echoOk = wanted.length === 0 || readback.every((r) => r.match);
  const missing = readback.filter((r) => !r.match).map((r) => r.name);
  checks.push({
    name: '提交内容在回执页可核对',
    ok: echoOk,
    detail: wanted.length === 0 ? '本次未提交具体字段值' : (echoOk ? '已提交的 ' + wanted.length + ' 项内容均可在回执页核对' : '回执页未见以下内容：' + missing.join('、')),
  });

  const pageHash = sha256Of(input.text);
  checks.push({ name: '回执页全文已哈希留档', ok: pageHash.length === 64, detail: 'sha256 ' + pageHash.slice(0, 16) + '…' });

  return {
    verified: code !== '' && leftForm && failure.length === 0 && echoOk,
    code,
    url: input.url,
    title: input.title,
    pageHash,
    readback,
    checks,
    capturedAt: input.capturedAt,
  };
}