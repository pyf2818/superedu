/** 右下角提醒：失败报告/采集结果统一走这里，不再散落在各面板的角落文字里 */
import { reactive } from 'vue';

export type ToastTone = 'info' | 'success' | 'warn' | 'error';

export interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  detail?: string;
}

export const toasts = reactive<{ items: ToastItem[] }>({ items: [] });

let seq = 0;

export function dismissToast(id: number): void {
  toasts.items = toasts.items.filter((item) => item.id !== id);
}

/** 同标题的提醒只留最新一条：反复采集失败不该刷满右下角 */
export function pushToast(input: { tone?: ToastTone; title: string; detail?: string; ttl?: number }): void {
  const dup = toasts.items.find((item) => item.title === input.title);
  if (dup) dismissToast(dup.id);
  const id = ++seq;
  toasts.items.push({ id, tone: input.tone ?? 'info', title: input.title, detail: input.detail });
  if (toasts.items.length > 4) toasts.items.shift();
  window.setTimeout(() => dismissToast(id), input.ttl ?? 9000);
}