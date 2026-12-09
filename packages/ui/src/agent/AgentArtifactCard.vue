<template>
  <article class="artifact">
    <header class="artifact__head">
      <AppTag :tone="tone">{{ typeLabel }}</AppTag>
      <span class="artifact__version">v{{ artifact.version }}</span>
    </header>
    <h4 class="artifact__title">{{ artifact.title }}</h4>
    <p class="artifact__status">{{ statusLabel }}</p>
    <div class="artifact__acts">
      <AppButton v-if="url" size="sm" variant="soft" @click="emit('preview', url)">预览</AppButton>
      <a v-if="url" class="artifact__link" :href="url" target="_blank" rel="noreferrer">新窗口打开</a>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ArtifactRef } from '@superedu/sdk';
import AppButton from '../primitives/AppButton.vue';
import AppTag from '../primitives/AppTag.vue';

const props = defineProps<{ artifact: ArtifactRef; url?: string }>();
const emit = defineEmits<{ preview: [url: string] }>();

const TYPE_LABELS: Record<string, string> = {
  'lesson-plan': '教案',
  courseware: '课件',
  animation: '动画',
  worksheet: '任务单',
  exam: '试卷',
  doc: '文稿',
  sheet: '表格',
  slides: '演示',
  chart: '图表',
};

const typeLabel = computed(() => TYPE_LABELS[props.artifact.type] ?? props.artifact.type);
const tone = computed<'primary' | 'success' | 'warning' | 'danger'>(() => {
  if (props.artifact.status === 'ready') return 'success';
  if (props.artifact.status === 'needs_revision') return 'warning';
  if (props.artifact.status === 'failed') return 'danger';
  return 'primary';
});
const statusLabel = computed(() => {
  const map: Record<string, string> = { generating: '生成中', ready: '已通过校验', needs_revision: '待修订', failed: '生成失败' };
  return map[props.artifact.status] ?? props.artifact.status;
});
</script>

<style scoped>
.artifact { display: grid; gap: var(--space-2); padding: var(--space-3);
  border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface); }
.artifact__head { display: flex; align-items: center; justify-content: space-between; }
.artifact__version { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.artifact__title { font-size: var(--font-size-base); color: var(--color-text-primary); }
.artifact__status { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.artifact__acts { display: flex; align-items: center; gap: var(--space-3); }
.artifact__link { font-size: var(--font-size-xs); color: var(--color-primary); }
</style>
