/** 运行中发送＝先进队列，本轮结束（busy 由真变假）再按序自动发出；新对话清空队列 */
import { onScopeDispose, ref, watch, type Ref } from 'vue';
import { NEW_CHAT_EVENT } from './history.ts';

export function useComposerQueue(
  busy: Readonly<Ref<boolean>>,
  draft: Ref<string>,
  emitSubmit: (prompt: string) => void,
) {
  const queue = ref<string[]>([]);

  /** 运行中点发送：把草稿收进队列并清空输入框，返回是否已消费这次输入 */
  function enqueue(): boolean {
    const value = draft.value.trim();
    if (!value) return false;
    queue.value = [...queue.value, value];
    draft.value = '';
    return true;
  }

  function drop(index: number): void {
    queue.value = queue.value.filter((_, i) => i !== index);
  }

  function clearQueue(): void {
    queue.value = [];
  }

  watch(busy, (now, prev) => {
    if (now || !prev || !queue.value.length) return;
    const [next, ...rest] = queue.value;
    queue.value = rest;
    if (next) emitSubmit(next);
  });
  // 新对话意味着上一轮语境作废：排队的消息不该再被自动发出去
  window.addEventListener(NEW_CHAT_EVENT, clearQueue);
  onScopeDispose(() => { window.removeEventListener(NEW_CHAT_EVENT, clearQueue); });

  return { queue, enqueue, drop, clearQueue };
}
