<!-- 资料预览抽屉：文本类直读原文，网页用 sandbox iframe，二进制只给下载，不硬编一个假预览 -->
<template>
  <div v-if="item" class="mask" @click.self="emit('close')">
    <section class="panel" role="dialog" aria-label="资料预览" :style="{ width: 'min(' + panelPx + 'px, 92vw)' }">
      <PaneResizeHandle v-model:width="panelPx" class="panel__handle"
        storage-key="superedu:library-preview-width" :min="420" :max="980" :initial="720"
        edge="left" label="调整资料预览宽度" />
      <header class="head">
        <div class="head__text">
          <p class="head__name">{{ item.name }}</p>
          <p class="head__meta">{{ item.kind }} · {{ size }} · {{ item.group || '未分组' }}</p>
        </div>
        <div class="head__acts">
          <AppButton v-if="item.kind !== 'binary'" size="sm" @click="emit('edit', item)">在编辑器打开</AppButton>
          <a class="head__dl" :href="item.url" :download="item.name">下载原文</a>
          <button type="button" class="head__close" title="关闭" @click="emit('close')"><AppIcon name="close" :size="14" /></button>
        </div>
      </header>

      <div class="body">
        <p v-if="loading" class="hint">读取中…</p>
        <p v-else-if="error" class="hint hint--bad">{{ error }}</p>
        <iframe v-else-if="item.kind === 'html'" class="frame" :src="item.url" sandbox="" referrerpolicy="no-referrer" title="预览" />
        <table v-else-if="grid.length" class="sheet">
          <tbody>
            <tr v-for="(row, r) in grid.slice(0, 60)" :key="r">
              <td v-for="(cell, c) in row" :key="c">{{ cell }}</td>
            </tr>
          </tbody>
        </table>
        <pre v-else-if="text" class="text">{{ text }}</pre>
        <p v-else class="hint">这份文件没有可显示的文本内容；二进制文件请下载后打开。</p>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { AppButton, AppIcon, PaneResizeHandle } from '@superedu/ui';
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

const size = computed(() => {
  const bytes = props.item?.size ?? 0;
  return bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KB';
});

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
.head { display: flex; align-items: flex-start; gap: var(--space-2); padding: var(--space-3); border-bottom: 1px solid var(--color-border); }
.head__text { flex: 1; min-width: 0; display: grid; gap: 2px; }
.head__name { margin: 0; font-size: var(--font-size-sm); font-weight: var(--font-weight-semibold); word-break: break-all; }
.head__meta { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.head__acts { display: flex; align-items: center; gap: var(--space-2); }
.head__dl { font-size: var(--font-size-xs); color: var(--color-text-secondary); text-decoration: none; border-bottom: 1px dashed currentColor; }
.head__close { padding: 4px; color: var(--color-text-tertiary); background: transparent; border: 0; border-radius: 4px; cursor: pointer; }
.body { flex: 1; min-height: 0; overflow: auto; padding: var(--space-3); }
.text { margin: 0; font-family: var(--font-mono, monospace); font-size: var(--font-size-xs); line-height: 1.7; white-space: pre-wrap; word-break: break-word; }
.sheet { border-collapse: collapse; font-size: var(--font-size-xs); }
.sheet td { padding: 4px 8px; border: 1px solid var(--color-border); white-space: nowrap; }
.frame { width: 100%; height: 100%; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: #fff; }
.hint { margin: 0; font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.hint--bad { color: #c62828; }
</style>