<!--
  正文结论区块：Markdown 排版（标题/列表/表格/代码块/引用/提示块）+ 关键词着色，
  代码块右上角带「复制」按钮（事件委托，渲染器保持纯函数）；流式时末尾挂光标；
  跑完后底部一排动作 + tokens 徽标。HTML 全部由 renderMarkdown 先转义再生成白名单标签。
-->
<template>
  <div class="turn__body">
    <!-- eslint-disable-next-line vue/no-v-html -->
    <div class="md md--rich" v-html="html" @click="onCodeCopy" />
    <span v-if="props.streaming" class="caret" aria-hidden="true" />
    <div v-if="!props.streaming && props.text" class="turn__acts">
      <button type="button" class="act" title="复制正文" @click="copyWhole">
        <AppIcon :name="copied ? 'check' : 'copy'" :size="13" />
      </button>
      <button v-if="wants('retry')" type="button" class="act" title="按原提问重新跑一轮" @click="emit('retry')">
        <AppIcon name="history" :size="13" /><span>重试</span>
      </button>
      <button v-if="wants('save')" type="button" class="act" title="存为素材（写入资料库）" @click="emit('save-material', props.text)">
        <AppIcon name="bookmark" :size="13" /><span>存为素材</span>
      </button>
      <button v-if="wants('branch')" type="button" class="act" title="带着这段结论开新对话继续问" @click="emit('branch', props.text)">
        <AppIcon name="link" :size="13" /><span>分支</span>
      </button>
      <button v-if="wants('studio')" type="button" class="act" title="把正文送进创作台继续加工" @click="emit('to-studio', props.text)">
        <AppIcon name="doc" :size="13" /><span>送进创作台</span>
      </button>
      <span v-if="props.tokens" class="acts__tokens">{{ tokenLabel(props.tokens) }} tokens</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import AppIcon from '../primitives/AppIcon.vue';
import { renderMarkdown } from './markdown.ts';

const props = withDefaults(defineProps<{
  text: string;
  streaming?: boolean;
  tokens?: number;
  actions?: Array<'retry' | 'save' | 'branch' | 'studio'>;
}>(), { streaming: false, tokens: 0, actions: () => [] });
const emit = defineEmits<{
  retry: [];
  'save-material': [text: string];
  branch: [text: string];
  'to-studio': [text: string];
}>();

/** 流式时每个 token 全量重解析是 O(n²)：与 MarkdownBody 同一套 80ms 节流 */
const html = ref(renderMarkdown(props.text, { copy: true }));
let lastAt = 0;
let timer: number | undefined;
watch(() => props.text, (text) => {
  const now = Date.now();
  if (now - lastAt >= 80) { lastAt = now; html.value = renderMarkdown(text, { copy: true }); return; }
  if (timer !== undefined) return;
  timer = window.setTimeout(() => {
    timer = undefined;
    lastAt = Date.now();
    html.value = renderMarkdown(props.text, { copy: true });
  }, 80);
});
onBeforeUnmount(() => { if (timer !== undefined) window.clearTimeout(timer); });

const copied = ref(false);
function flashCopied(): void {
  copied.value = true;
  window.setTimeout(() => { copied.value = false; }, 1500);
}
function copyWhole(): void {
  writeClipboard(props.text, flashCopied);
}
/** 代码块复制：点按钮时取同组 <code> 的文本（v-html 内无法挂组件方法，走事件委托） */
function onCodeCopy(event: MouseEvent): void {
  const btn = (event.target as HTMLElement | null)?.closest?.('.md-code-copy__btn');
  if (!btn) return;
  const code = btn.closest('.md-code')?.querySelector('code');
  const text = code?.textContent ?? '';
  writeClipboard(text, () => {
    btn.textContent = '已复制';
    window.setTimeout(() => { btn.textContent = '复制'; }, 1500);
  });
}
function writeClipboard(text: string, done: () => void): void {
  try {
    const pending = navigator.clipboard?.writeText(text);
    if (pending && typeof pending.then === 'function') pending.then(done).catch(() => { /* 权限被拒时不撒谎 */ });
    else done();
  } catch { /* 无剪贴板环境静默 */ }
}
const wants = (name: string): boolean => props.actions.includes(name as 'retry');
function tokenLabel(tokens: number): string {
  return tokens >= 10000 ? (tokens / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(tokens);
}
</script>

<style scoped src="./turn-body.css"></style>
<style scoped src="./markdown-body.css"></style>
