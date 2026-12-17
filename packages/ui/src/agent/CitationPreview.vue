<!-- 引用依据预览：点「引用证据」里的文档标题弹窗，拉知识库原文全文看，不再只有一句片段 -->
<template>
  <Teleport to="body">
    <div class="cp" @click.self="emit('close')">
      <div class="cp__panel" role="dialog" aria-label="引用依据预览">
        <header class="cp__head">
          <AppIcon name="book" :size="14" />
          <h3 class="cp__title" :title="source.docTitle">{{ source.docTitle }}</h3>
          <button type="button" class="cp__close" title="关闭（Esc）" @click="emit('close')">
            <AppIcon name="close" :size="14" />
          </button>
        </header>
        <div class="cp__snippet">
          <span class="cp__tag">引用片段</span>
          <p>{{ source.snippet || '（没有可用片段）' }}</p>
        </div>
        <div class="cp__body">
          <p v-if="loading" class="cp__state">正在读取原文…</p>
          <p v-else-if="error" class="cp__state cp__state--err">{{ error }}</p>
          <pre v-else class="cp__text">{{ text }}</pre>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { fetchKbDoc, type Citation } from '@superedu/sdk';
import AppIcon from '../primitives/AppIcon.vue';

const props = defineProps<{ source: Citation }>();
const emit = defineEmits<{ close: [] }>();

const loading = ref(true);
const error = ref('');
const text = ref('');
let seq = 0;

async function load(): Promise<void> {
  const mine = ++seq;
  loading.value = true;
  error.value = '';
  text.value = '';
  if (!props.source.docId) {
    loading.value = false;
    error.value = '这条依据没有关联知识库文档，下面只有检索时命中的片段。';
    return;
  }
  try {
    const res = await fetchKbDoc(props.source.docId);
    if (mine !== seq) return;
    text.value = res.doc?.text ?? '';
    if (!text.value) error.value = '文档内容为空。';
  } catch {
    if (mine !== seq) return;
    error.value = '知识库文档找不到或没有权限查看，下面只有检索时命中的片段。';
  } finally {
    if (mine === seq) loading.value = false;
  }
}

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close');
}

watch(() => props.source, load, { immediate: true });
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<style scoped>
.cp { position: fixed; inset: 0; z-index: var(--z-modal, 60); display: grid; place-items: center; padding: 24px; background: var(--color-mask); }
.cp__panel {
  width: min(860px, 100%); max-height: calc(100vh - 48px); display: grid; grid-template-rows: auto auto minmax(0, 1fr); gap: 10px;
  padding: 18px 20px; background: var(--color-bg-elevated); border: 1px solid var(--color-border);
  border-radius: var(--radius-lg); box-shadow: var(--shadow-pop); box-sizing: border-box;
}
.cp__head { display: flex; align-items: center; gap: 8px; min-width: 0; color: var(--color-text-primary); }
.cp__title { margin: 0; flex: 1; min-width: 0; font-size: var(--font-size-base); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp__close { border: none; background: none; color: var(--color-text-tertiary); cursor: pointer; padding: 4px; border-radius: var(--radius-sm); }
.cp__close:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
.cp__snippet { padding: 10px 12px; background: var(--color-surface); border-left: 3px solid var(--color-primary); border-radius: var(--radius-sm); }
.cp__tag { font-size: 11px; color: var(--color-text-tertiary); }
.cp__snippet p { margin: 4px 0 0; font-size: var(--font-size-sm); line-height: 1.6; color: var(--color-text-secondary); white-space: pre-wrap; word-break: break-word; }
.cp__body { min-height: 0; overflow: auto; border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: 12px 14px; }
.cp__state { margin: 0; font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.cp__state--err { color: var(--color-danger); }
.cp__text { margin: 0; font-family: inherit; font-size: var(--font-size-sm); line-height: 1.7; color: var(--color-text-primary); white-space: pre-wrap; word-break: break-word; }
</style>
