<!-- 赛程时间线：按规程/报名/材料/比赛/公示分组，「未精确到天」节点单独提示待核对 -->
<template>
  <AppCard title="赛程时间线">
    <div class="filters">
      <button v-for="group in GROUPS" :key="group" type="button" class="filters__btn"
        :class="{ 'filters__btn--on': group === active }" @click="active = group">
        {{ group }}<span class="filters__count">{{ groups[group] ?? 0 }}</span>
      </button>
    </div>

    <p v-if="needsReview" class="warn">有 {{ needsReview }} 条节点原文只给出「年+月」或「月+日」级日期、未精确到天，已标注待核对，发布前请以官方文件为准。</p>

    <AppTimeline :items="items" empty="当前分组还没有可确认节点：请先登记信息源并采集，未公布的安排不会被推测。" />

    <details v-if="filtered.length" class="raw">
      <summary>查看节点来源与原文证据</summary>
      <ul class="raw__list">
        <li v-for="node in filtered" :key="node.id" class="raw__item">
          <span class="raw__head">{{ node.date ?? node.dateText }} · {{ node.category }} · {{ node.sourceName }}（{{ confidenceText(node.confidence) }}）</span>
          <span class="raw__evidence">{{ node.evidence }}</span>
          <a v-if="node.sourceUrl" class="raw__url" :href="node.sourceUrl" target="_blank" rel="noreferrer">打开来源</a>
        </li>
      </ul>
    </details>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { AppCard, AppTimeline } from '@superedu/ui';
import type { CompNode } from '../../../app/api-client.ts';

const props = defineProps<{ nodes: CompNode[]; groups: Record<string, number>; needsReview: number }>();

const GROUPS = ['规程', '报名', '材料', '比赛', '公示', '其他'];
const active = ref('报名');

const filtered = computed(() => props.nodes.filter((n) => n.category === active.value));
const items = computed<Array<{ title: string; meta: string; tone: 'info' | 'success' | 'warning' }>>(() => filtered.value.map((n) => ({
  title: (n.date ?? n.dateText + '（日期需核对）') + ' · ' + n.title,
  meta: n.category + ' · 来源：' + n.sourceName,
  tone: n.date ? (n.confidence === 'high' ? 'success' : 'info') : 'warning',
})));

function confidenceText(level: CompNode['confidence']): string {
  return level === 'high' ? '日期完整' : level === 'medium' ? '缺年份' : '信息不足';
}
</script>

<style scoped>
.filters { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-bottom: var(--space-3); }
.filters__btn { display: inline-flex; align-items: center; gap: 4px; padding: 3px var(--space-3);
  border: 1px solid var(--color-border); border-radius: 999px; background: var(--color-surface);
  color: var(--color-text-secondary); font-size: var(--font-size-xs); cursor: pointer; }
.filters__btn--on { border-color: var(--color-primary); color: var(--color-primary); background: var(--color-primary-soft); }
.filters__count { color: var(--color-text-tertiary); }
.warn { margin-bottom: var(--space-2); font-size: var(--font-size-xs); color: var(--color-warning); }
.raw { margin-top: var(--space-3); font-size: var(--font-size-sm); }
.raw__list { display: grid; gap: var(--space-2); margin: var(--space-2) 0 0; padding: 0; list-style: none; }
.raw__item { display: grid; gap: 2px; padding: var(--space-2); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); }
.raw__head { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.raw__evidence { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.raw__url { font-size: var(--font-size-xs); color: var(--color-primary); }
</style>
