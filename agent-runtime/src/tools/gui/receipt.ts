/**
 * 浏览器填报回执三重校验（G5）：提交类动作不能只看「点成功了」，必须拿到三重证据才认。
 *
 * 三重视角（至少 2 重成立，且必须包含 DOM 文本或 URL 之一；纯截图不能单独证明提交）：
 *  1. URL 变化：跳到了确认页 / 回执页；
 *  2. DOM 文本变化：出现了成功、回执、编号等文字；
 *  3. 截图证据：页面截图已落盘，可人工回看。
 * 这不是「宽松通过」——三重里缺两重就明确报 receipt_incomplete，绝不把不确定当成功。
 */
export interface ReceiptInput {
  urlBefore: string;
  urlAfter: string;
  textBefore: string;
  textAfter: string;
  screenshot?: string | null;
  /** 期待在提交后页面出现的关键词；命中任意一个即算文本强证据 */
  expectKeywords?: string[];
}

export interface ReceiptResult {
  ok: boolean;
  code: string;
  message: string;
  checks: { url: boolean; text: boolean; screenshot: boolean };
  score: number;
}

const SUCCESS_WORDS = ['提交成功', '已提交', '报名成功', '回执', '受理', '确认页', '完成', 'success', 'submitted'];

/** 归一化页面文本：只比可见内容，忽略空白与大小写差异 */
export function normalizeText(text: string): string {
  return String(text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function changedUrl(before: string, after: string): boolean {
  const a = (String(before ?? '').split('#')[0] ?? '').replace(/\/$/, '');
  const b = (String(after ?? '').split('#')[0] ?? '').replace(/\/$/, '');
  return Boolean(a && b && a !== b);
}

export function changedText(before: string, after: string, keywords: string[] = []): boolean {
  const a = normalizeText(before);
  const b = normalizeText(after);
  if (!b) return false;
  if (!a || a !== b) {
    const words = [...SUCCESS_WORDS, ...keywords.map((k) => k.toLowerCase())];
    if (words.some((word) => word && b.includes(word))) return true;
  }
  // 文本确实变了，且变化幅度足以排除「时间戳刷新」这类噪声
  return Boolean(a) && a !== b && Math.abs(b.length - a.length) > 4;
}

export function verifyReceipt(input: ReceiptInput): ReceiptResult {
  const checks = {
    url: changedUrl(input.urlBefore, input.urlAfter),
    text: changedText(input.textBefore, input.textAfter, input.expectKeywords ?? []),
    screenshot: Boolean(input.screenshot),
  };
  const score = Number(checks.url) + Number(checks.text) + Number(checks.screenshot);
  const enough = score >= 2 && (checks.url || checks.text);
  const labels = [
    checks.url ? 'URL 已变化' : 'URL 未变化',
    checks.text ? '页面文本已变化' : '页面文本未变化',
    checks.screenshot ? '截图已留存' : '截图未留存',
  ].join('；');
  return {
    ok: enough,
    code: enough ? 'ok' : 'receipt_incomplete',
    message: enough
      ? '提交回执三重校验通过（' + labels + '）'
      : '提交回执校验不足：' + labels + '；不能仅凭点击成功就认定已提交',
    checks,
    score,
  };
}
