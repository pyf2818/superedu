<!--
  文本 / Markdown / HTML 预览器：单栏。
  默认只看渲染结果（这就是给人看的那一面），要改内容再切到源码；不再左右分栏。
-->
<template>
  <div class="te" :class="'te--' + mode">
    <div v-if="mode === 'edit'" class="te__pane">
      <textarea
        class="te__area"
        :value="text"
        spellcheck="false"
        :placeholder="placeholder"
        @input="emit('edit', ($event.target as HTMLTextAreaElement).value)"
      />
    </div>
    <div v-else class="te__pane te__pane--preview">
      <iframe v-if="kind === 'html' && previewUrl" class="te__frame" :src="previewUrl" title="HTML 预览" sandbox="allow-scripts" />
      <div v-else class="te__paper">
        <div class="te__doc md" v-html="rendered" />
        <p v-if="!text.trim()" class="te__blank">这份文件还没有内容。</p>
      </div>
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

type Mode = 'preview' | 'edit';
const MODES: Array<{ id: Mode; label: string }> = [
  { id: 'preview', label: '预览' },
  { id: 'edit', label: '编辑' },
];
/** 默认就是预览：要改再点「编辑」，不用每回都对着源码栏 */
const mode = ref<Mode>('preview');
watch(() => props.kind, () => { mode.value = 'preview'; });

const placeholder = computed(() => (props.kind === 'html' ? '<!doctype html> …' : '# 标题\n\n正文段落'));
const rendered = computed(() => (props.text.trim() ? renderMarkdown(props.text) : ''));
</script>

<style scoped>
.te { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); height: 100%; min-height: 0; background: var(--color-bg); }
.te__pane { min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: auto; }
.te__pane--preview { background: var(--color-bg); }
.te__area {
  flex: 1; width: 100%; min-height: 0; padding: 24px var(--space-5); border: none; outline: none; resize: none;
  background: var(--color-bg); color: var(--color-text-primary);
  font-family: var(--font-family-mono); font-size: var(--font-size-xs); line-height: 1.75;
}
.te__frame { width: 100%; height: 100%; min-height: 100%; border: none; background: #fff; }
/* 预览区：一张居中的纸，正文宽度固定在一屏能读完的范围 */
.te__paper {
  width: 100%; max-width: 780px; margin: 0 auto; padding: 28px 32px 56px;
}
.te__doc { font-size: var(--font-size-sm); line-height: 1.9; color: var(--color-text-secondary); }
.te__doc :deep(h1), .te__doc :deep(h2), .te__doc :deep(h3), .te__doc :deep(h4) {
  color: var(--color-text-primary); line-height: 1.45; margin: var(--space-5) 0 var(--space-2);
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
.te__blank { margin: var(--space-5) 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); text-align: center; }

/* 视图切换：浮在右上角的一小条，不占排版位置 */
.te__modes {
  position: absolute; top: 8px; right: 10px; display: flex; gap: 2px;
  padding: 2px; border-radius: var(--radius-full); background: var(--color-bg-elevated);
  border: 1px solid var(--color-border); box-shadow: var(--shadow-card); z-index: 2;
}
.te__mode {
  border: none; background: transparent; padding: 2px 10px; border-radius: var(--radius-full);
  font-size: 11px; color: var(--color-text-tertiary); cursor: pointer;
}
.te__mode:hover { color: var(--color-text-secondary); }
.te__mode--on { background: var(--color-tint); color: var(--color-text-primary); }
</style>
