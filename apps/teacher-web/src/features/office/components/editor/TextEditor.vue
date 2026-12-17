<!--
  文本 / Markdown / HTML 文档编辑器：左边改字，右边看效果。
  HTML 用真 iframe 打开工作区里的同名文件，看到的就是浏览器里的样子；MD 走本地渲染。
-->
<template>
  <div class="te" :class="'te--' + mode">
    <div v-if="mode !== 'preview'" class="te__pane">
      <textarea
        ref="areaEl"
        class="te__area"
        :value="text"
        spellcheck="false"
        :placeholder="placeholder"
        @input="emit('edit', ($event.target as HTMLTextAreaElement).value)"
        @scroll="onAreaScroll"
      />
    </div>
    <div v-if="mode !== 'code'" ref="previewEl" class="te__pane te__pane--preview" @scroll="onPreviewScroll">
      <iframe v-if="kind === 'html' && previewUrl" class="te__frame" :src="previewUrl" title="HTML 预览" sandbox="allow-scripts" />
      <!-- eslint-disable-next-line vue/no-v-html -->
      <div v-else class="te__doc md" v-html="rendered" />
    </div>
    <div class="te__modes">
      <button
        v-for="item in MODES"
        :key="item.id"
        type="button"
        class="te__mode"
        :class="{ 'te__mode--on': mode === item.id }"
        @click="mode = item.id"
      >{{ item.label }}</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { renderMarkdown } from '../../../../shared/markdown.ts';

const props = defineProps<{ text: string; kind: 'text' | 'doc' | 'html'; previewUrl?: string }>();
const emit = defineEmits<{ edit: [text: string] }>();

type Mode = 'split' | 'preview' | 'code';
const MODES: Array<{ id: Mode; label: string }> = [
  { id: 'split', label: '分栏' },
  { id: 'preview', label: '只看渲染' },
  { id: 'code', label: '只看源码' },
];
/** 网页默认「只看渲染」：分栏会把页面挤成一条；改代码时再切回分栏或只看源码 */
const mode = ref<Mode>(props.kind === 'html' ? 'preview' : 'split');
watch(() => props.kind, (k) => { mode.value = k === 'html' ? 'preview' : 'split'; });

const placeholder = computed(() => (props.kind === 'html' ? '<!doctype html> …' : '# 标题\n\n正文段落'));
const rendered = computed(() => (props.text.trim() ? renderMarkdown(props.text) : '<p class="te__empty">还没有内容：左边写，右边即时出效果。</p>'));

const areaEl = ref<HTMLTextAreaElement | null>(null);
const previewEl = ref<HTMLDivElement | null>(null);
let syncing = false;

/** 源码与预览按滚动比例联动；用 rAF 解锁，避免设置 scrollTop 又触发反向同步形成抖动 */
function syncScroll(from: HTMLElement | null, to: HTMLElement | null): void {
  if (syncing || !from || !to) return;
  const fromMax = from.scrollHeight - from.clientHeight;
  const toMax = to.scrollHeight - to.clientHeight;
  if (fromMax <= 0 || toMax <= 0) return;
  syncing = true;
  to.scrollTop = (from.scrollTop / fromMax) * toMax;
  window.requestAnimationFrame(() => { syncing = false; });
}
function onAreaScroll(): void { syncScroll(areaEl.value, previewEl.value); }
function onPreviewScroll(): void { syncScroll(previewEl.value, areaEl.value); }
</script>

<style scoped>
.te { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); height: 100%; min-height: 0; }
/* 窄面板（窗口缩放、抽屉拖窄）下分栏改为上下堆叠，两边都不被挤成细条。
   容器是 EditorPanel 的 .ed__body：容器查询不能给容器自身设样式，写在这里永远不生效 */
@container (max-width: 560px) {
  .te--split { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) minmax(0, 1fr); }
  .te--split .te__pane--preview { border-left: 0; border-top: 1px solid var(--color-border); }
}
.te--preview { grid-template-columns: minmax(0, 1fr); }
.te--code { grid-template-columns: minmax(0, 1fr); }
.te__pane { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.te__pane--preview { border-left: 1px solid var(--color-border); background: var(--color-bg-elevated); overflow: auto; }
.te__area {
  flex: 1; width: 100%; min-height: 0; padding: 38px var(--space-4) var(--space-4); border: none; outline: none; resize: none;
  background: var(--color-bg); color: var(--color-text-primary);
  font-family: var(--font-family-mono); font-size: var(--font-size-xs); line-height: 1.75;
}
.te__frame { width: 100%; height: 100%; border: none; background: #fff; }
/* 顶部留出浮层「分栏/只看…」的高度，正文第一行不被盖住 */
.te__doc { padding: 38px var(--space-5) var(--space-4); font-size: var(--font-size-sm); line-height: 1.8; color: var(--color-text-secondary); }
.te__doc :deep(h1), .te__doc :deep(h2), .te__doc :deep(h3), .te__doc :deep(h4) {
  color: var(--color-text-primary); line-height: 1.4; margin: var(--space-5) 0 var(--space-2);
}
.te__doc :deep(h1) { font-size: var(--font-size-lg); }
.te__doc :deep(h2) { font-size: var(--font-size-base); }
.te__doc :deep(h3), .te__doc :deep(h4) { font-size: var(--font-size-sm); }
.te__doc :deep(p) { margin: 0 0 var(--space-3); }
.te__doc :deep(li) { margin-bottom: 4px; }
.te__doc :deep(ul), .te__doc :deep(ol) { margin: 0 0 var(--space-3); padding-left: 20px; }
.te__doc :deep(table) { width: 100%; border-collapse: collapse; font-size: var(--font-size-xs); margin-bottom: var(--space-3); }
.te__doc :deep(th), .te__doc :deep(td) { border: 1px solid var(--color-border); padding: 4px 8px; text-align: left; }
.te__doc :deep(th) { background: var(--color-tint); color: var(--color-text-primary); font-weight: var(--font-weight-medium); }
.te__doc :deep(code) { font-family: var(--font-family-mono); background: var(--color-code-bg); padding: 1px 4px; border-radius: var(--radius-xs); }
.te__doc :deep(pre) { background: var(--color-code-bg); padding: var(--space-3); border-radius: var(--radius-sm); overflow-x: auto; }
.te__doc :deep(.te__empty) { color: var(--color-text-tertiary); }

/* 视图切换：浮在右上角的一小条，不占排版位置 */
.te__modes {
  position: absolute; top: 6px; right: 8px; display: flex; gap: 2px;
  padding: 2px; border-radius: var(--radius-full); background: var(--color-bg-elevated);
  border: 1px solid var(--color-border); box-shadow: var(--shadow-card); z-index: 2;
}
.te__mode {
  border: none; background: transparent; padding: 2px 8px; border-radius: var(--radius-full);
  font-size: 10px; color: var(--color-text-tertiary); cursor: pointer;
}
.te__mode:hover { color: var(--color-text-secondary); }
.te__mode--on { background: var(--color-tint); color: var(--color-text-primary); }
</style>