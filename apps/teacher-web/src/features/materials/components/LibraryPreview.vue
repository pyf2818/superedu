<!-- 资料预览抽屉：文本类直读原文，网页用 sandbox iframe，二进制只给下载，不硬编一个假预览 -->
<template>
  <div v-if="item" class="mask" @click.self="emit('close')">
    <section class="panel" role="dialog" aria-label="资料预览" :style="{ width: 'min(' + panelPx + 'px, 92vw)' }">
      <PaneResizeHandle v-model:width="panelPx" class="panel__handle"
        storage-key="superedu:library-preview-width" :min="420" :max="980" :initial="720"
        edge="left" label="调整资料预览宽度" />
      <PreviewHead
        :title="item.name"
        :file-name="item.name"
        :size="item.size"
        :badge="item.kind"
        :tone="item.kind === 'html' ? 'primary' : item.kind === 'binary' ? 'warning' : 'neutral'"
        closable
        @close="emit('close')"
      >
        <template #actions>
          <AppButton v-if="item.kind !== 'binary'" size="sm" @click="emit('edit', item)">在编辑器打开</AppButton>
          <a class="head__dl" :href="item.url" :download="item.name">下载原文</a>
        </template>
      </PreviewHead>

      <div class="body">
        <p v-if="loading" class="hint">读取中…</p>
        <p v-else-if="error" class="hint hint--bad">{{ error }}</p>
        <iframe v-else-if="item.kind === 'html'" class="frame" :src="item.url" sandbox="" referrerpolicy="no-referrer" title="预览" />
        <PreviewTable v-else-if="grid.length" :text="gridToText(grid)" />
        <pre v-else-if="text" class="text">{{ text }}</pre>
        <p v-else class="hint">这份文件没有可显示的文本内容；二进制文件请下载后打开。</p>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { AppButton, PreviewHead, PreviewTable, PaneResizeHandle } from '@superedu/ui';
import { fetchDoc } from '../../../app/api-client.ts';
import type { LibraryItem } from '../useLibrary.ts';

const props = defineProps<{ item: LibraryItem | null }>();
const emit = defineEmits<{ close: []; edit: [item: LibraryItem] }>();

const text = ref('');
const grid = ref<string[][]>([]);
const loading = ref(false);
const error = ref('');
/** 资料预览宽度：表格与网页 iframe 都吃宽度，默认 720 可拖并记住 */
const panelPx = ref(720);

/** 服务端二位网格 → TSV 文本，交给统一表格预览渲染（斑马纹 + 表头吸顶） */
function gridToText(grid: string[][]): string {
  return grid.map((row) => row.join('\t')).join('\n');
}

watch(() => props.item, async (item) => {
  text.value = '';
  grid.value = [];
  error.value = '';
  if (!item || item.kind === 'binary' || item.kind === 'html') return;
  loading.value = true;
  try {
    const { item: view } = await fetchDoc(item.name);
    text.value = view.text ?? '';
    grid.value = view.grid ?? [];
  } catch (err) {
    error.value = '预览失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    loading.value = false;
  }
}, { immediate: true });
</script>

<style scoped>
.mask { position: fixed; inset: 0; z-index: 40; display: flex; justify-content: flex-end; background: rgba(15, 23, 42, 0.32); }
.panel { position: relative; display: flex; flex-direction: column; height: 100%; background: var(--color-surface); border-left: 1px solid var(--color-border); }
.panel__handle { z-index: 3; }
.head__dl { font-size: var(--font-size-xs); color: var(--color-text-secondary); text-decoration: none; border-bottom: 1px dashed currentColor; }
.body { flex: 1; min-height: 0; overflow: auto; padding: var(--space-3); }
.text { margin: 0; font-family: var(--font-mono, monospace); font-size: var(--font-size-xs); line-height: 1.7; white-space: pre-wrap; word-break: break-word; }
.frame { width: 100%; height: 100%; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: #fff; }
.hint { margin: 0; font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.hint--bad { color: #c62828; }
</style>