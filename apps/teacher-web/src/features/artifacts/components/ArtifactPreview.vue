<!-- 产物预览：文本类直接看内容，二进制类只给下载与原始链接，不做假预览 -->
<template>
  <AppCard :title="file ? file.name : '预览'">
    <p v-if="!file" class="hint">在左侧选择一个产物，这里显示内容或下载入口。</p>
    <template v-else>
      <p class="hint">{{ file.type.toUpperCase() }} · {{ file.size }} 字节 · {{ new Date(file.updatedAt).toLocaleString() }}</p>
      <pre v-if="text" class="preview">{{ text }}</pre>
      <p v-else-if="loading" class="hint">正在读取内容…</p>
      <p v-else class="hint">{{ error || '该类型不支持内联预览，请下载后查看。' }}</p>
      <div class="acts">
        <a class="link" :href="url" target="_blank" rel="noreferrer">在新标签打开原始文件</a>
        <a class="link" :href="url" :download="file.name">下载</a>
      </div>
    </template>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { AppCard } from '@superedu/ui';
import { artifactRawUrl, type ArtifactItem } from '@superedu/sdk';

const props = defineProps<{ file: ArtifactItem | null }>();
const TEXT_TYPES = ['md', 'json', 'csv', 'txt', 'html'];

const text = ref('');
const error = ref('');
const loading = ref(false);
const url = computed(() => (props.file ? artifactRawUrl(props.file.name) : ''));

watch(
  () => props.file?.name,
  async (name) => {
    text.value = '';
    error.value = '';
    if (!name || !props.file || !TEXT_TYPES.includes(props.file.type)) return;
    loading.value = true;
    try {
      const res = await fetch(artifactRawUrl(name));
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const raw = await res.text();
      // 只做只读展示，截断避免把大产物整个塞进页面
      text.value = raw.length > 4000 ? raw.slice(0, 4000) + String.fromCharCode(10) + '…（已截断，完整内容下载查看）' : raw;
    } catch (err) {
      error.value = '读取失败：' + (err as Error).message;
    } finally {
      loading.value = false;
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.preview { max-height: 320px; overflow: auto; padding: var(--space-2); font-size: var(--font-size-xs);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); white-space: pre-wrap; }
.acts { display: flex; gap: var(--space-3); margin-top: var(--space-2); }
.link { font-size: var(--font-size-xs); color: var(--color-primary); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); margin-bottom: var(--space-2); }
</style>
