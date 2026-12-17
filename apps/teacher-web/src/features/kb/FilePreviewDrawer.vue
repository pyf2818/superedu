<!--
  文件预览抽屉：从右侧滑出的窗口，展示文件完整内容（Markdown 排版，其余按原文）。
  自己取正文，父组件只管「当前看哪一条」。
-->
<template>
  <aside v-if="item" class="pre" role="dialog" aria-label="文件预览" :style="{ width: 'min(' + panelPx + 'px, 94%)' }">
    <PaneResizeHandle v-model:width="panelPx" class="pre__handle"
      storage-key="superedu:kb-file-preview-width" :min="360" :max="860" :initial="560"
      edge="left" label="调整文件预览宽度" />
    <header class="pre__head">
      <div class="pre__title">
        <strong class="pre__name">{{ item.name }}</strong>
        <span class="pre__meta">{{ item.dir === 'artifacts' ? 'Agent 产物' : '我上传的' }} · {{ sizeText(item.size) }}</span>
      </div>
      <button type="button" class="pre__x" title="关闭预览" @click="emit('close')">×</button>
    </header>

    <p v-if="note" class="pre__note" :class="{ 'pre__note--bad': status === 'unsupported' }">{{ note }}</p>
    <div v-if="loading" class="pre__state">正在读取文件内容…</div>
    <div v-else-if="text" class="pre__body">
      <MarkdownBody v-if="isMarkdown" :text="text" />
      <pre v-else class="pre__text">{{ text }}</pre>
    </div>
    <p v-else-if="status !== 'unsupported'" class="pre__state">这份文件没有可预览的文本内容。</p>

    <p v-if="item.excerpt" class="pre__excerpt">摘要：{{ item.excerpt }}</p>
    <footer class="pre__foot">
      <a class="pre__btn" :href="libraryExportUrl(item.id)" download>导出原件</a>
      <button type="button" class="pre__btn" :disabled="busy" @click="emit('index', item)">加入检索库</button>
    </footer>
  </aside>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { MarkdownBody, PaneResizeHandle } from '@superedu/ui';
import { fetchLibraryText, libraryExportUrl, type ExtractInfo, type LibraryItem } from '../../app/api-library.ts';

const props = defineProps<{ item: LibraryItem | null; busy?: boolean }>();
const emit = defineEmits<{ close: []; index: [item: LibraryItem] }>();

/** 预览上限：再大就不是「看内容」而是拖垮浏览器了，截断处会写明 */
const PREVIEW_LIMIT = 200_000;

const text = ref('');
const note = ref('');
const status = ref<ExtractInfo['status'] | 'unsupported'>('text');
const loading = ref(false);
/** 预览窗宽度：长文档与表格都吃宽度，默认 560 可拖并记住 */
const panelPx = ref(560);

const isMarkdown = computed(() => /\.(md|markdown)$/i.test(props.item?.name ?? ''));

function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + 'MB';
  if (bytes >= 1024) return Math.round(bytes / 1024) + 'KB';
  return bytes + 'B';
}

async function load(item: LibraryItem): Promise<void> {
  text.value = '';
  note.value = '';
  status.value = 'text';
  loading.value = true;
  try {
    const res = await fetchLibraryText(item.id);
    // 手速快时上一次的响应可能后到：不是当前条目就丢弃，别把别人的正文贴到新文件上
    if (props.item?.id !== item.id) return;
    status.value = res.status;
    note.value = res.note;
    const full = res.text ?? '';
    text.value = full.length > PREVIEW_LIMIT
      ? full.slice(0, PREVIEW_LIMIT) + '\n\n…… 文件较长，仅预览前 ' + PREVIEW_LIMIT.toLocaleString() + ' 个字符；完整内容请导出原件查看。'
      : full;
  } catch (err) {
    status.value = 'unsupported';
    note.value = '取正文失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    loading.value = false;
  }
}

watch(() => props.item?.id, () => { if (props.item) void load(props.item); }, { immediate: true });
</script>

<style scoped>
.pre {
  position: absolute; top: 0; right: 0; bottom: 0; z-index: 6;
  display: flex; flex-direction: column; gap: 8px;
  padding: var(--space-4) var(--space-5);
  border-left: 1px solid var(--color-border); background: var(--color-bg-elevated);
  box-shadow: -18px 0 40px rgba(0, 0, 0, .18); min-height: 0;
}
.pre__handle { z-index: 3; }
.pre__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.pre__title { display: grid; gap: 3px; min-width: 0; }
.pre__name { font-size: var(--font-size-sm); word-break: break-all; }
.pre__meta { font-size: 11px; color: var(--color-text-tertiary); }
.pre__x { padding: 0 6px; font-size: 18px; line-height: 1; color: var(--color-text-tertiary); background: transparent; border: 0; cursor: pointer; }
.pre__x:hover { color: var(--color-text-primary); }
.pre__note { margin: 0; font-size: 11px; color: var(--color-text-secondary); }
.pre__note--bad { color: var(--color-danger); }
.pre__state { padding: 18px 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); text-align: center; }
.pre__body { flex: 1 1 auto; min-height: 0; overflow: auto; padding-right: 4px; }
.pre__text {
  margin: 0; padding: 10px 12px; font-size: 12px; line-height: 1.75;
  white-space: pre-wrap; word-break: break-word; color: var(--color-text-secondary);
  background: var(--color-bg); border: 1px solid var(--color-border); border-radius: var(--radius-sm);
}
.pre__excerpt { margin: 0; font-size: 11px; color: var(--color-text-tertiary); }
.pre__foot { display: flex; gap: 6px; flex: none; padding-top: 6px; border-top: 1px solid var(--color-border); }
.pre__btn {
  display: inline-flex; align-items: center; padding: 6px 10px; font-size: var(--font-size-xs);
  color: var(--color-text-primary); background: var(--color-bg); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); cursor: pointer; text-decoration: none;
}
.pre__btn:hover:not(:disabled) { border-color: var(--color-primary); color: var(--color-primary); }
.pre__btn:disabled { opacity: .5; cursor: not-allowed; }
</style>