<!--
  右栏：采集结果、需要处理的源、文件中心、采集口径。
  这些东西操作时不一定要盯着，但少了就得来回翻页，所以常驻右栏；失败项永远列出来，不做折叠。
-->
<template>
  <AppCard title="上次采集">
    <p class="text">{{ runText }}</p>
    <ul class="stats">
      <li v-for="cat in CATEGORIES" :key="cat"><span>{{ cat }}</span><strong>{{ groups[cat] ?? 0 }}</strong></li>
    </ul>
  </AppCard>

  <AppCard v-if="brokenSources.length" title="需要处理的源">
    <ul class="broken">
      <li v-for="s in brokenSources" :key="s.id">
        <span class="broken__name">{{ s.name }}</span>
        <span class="broken__err">{{ s.lastError ?? '采集失败' }}</span>
        <button type="button" class="broken__retry" :disabled="busy" @click="emit('retry', s.id)">重试</button>
      </li>
    </ul>
  </AppCard>

  <FilePanel :files="files" :remote="remote" @upload="(p) => emit('upload', p)" />

  <AppCard title="口径">
    <ul class="rules">
      <li>只采官方页面与官方原文，二手转述不作为节点来源。</li>
      <li>原文只到「年+月」或「月+日」的，标「待核对」，不替官方补日期。</li>
      <li>规程、名单等文件存本地并按 SHA-256 留档，可回查原件。</li>
      <li>采集失败保留原因，界面不隐藏失败项。</li>
    </ul>
  </AppCard>
</template>

<script setup lang="ts">
import { AppCard } from '@superedu/ui';
import type { CompFile, CompRemoteFile, CompSource } from '../../../app/api-client.ts';
import FilePanel from './FilePanel.vue';

defineProps<{
  runText: string; groups: Record<string, number>; brokenSources: CompSource[];
  files: CompFile[]; remote: CompRemoteFile[]; busy: boolean;
}>();
const emit = defineEmits<{ retry: [sourceId: string]; upload: [payload: { name: string; text: string }] }>();

const CATEGORIES = ['规程', '报名', '材料', '比赛', '公示', '其他'];
</script>

<style scoped>
.text { font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.stats { display: grid; gap: var(--space-1, 4px); margin: var(--space-3) 0 0; padding: 0; list-style: none; }
.stats li { display: flex; justify-content: space-between; font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.broken { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.broken li { display: grid; gap: 2px; padding: var(--space-2); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.broken__name { font-size: var(--font-size-sm); }
.broken__err { font-size: var(--font-size-xs); color: var(--color-danger); }
.broken__retry { justify-self: start; border: none; background: none; color: var(--color-primary); font-size: var(--font-size-xs); cursor: pointer; }
.rules { display: grid; gap: var(--space-2); margin: 0; padding-left: var(--space-4); font-size: var(--font-size-xs); color: var(--color-text-secondary); }
</style>