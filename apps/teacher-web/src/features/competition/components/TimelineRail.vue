<!--
  赛程时间轴：按「年-月」分组，左侧一根轴线 + 月份刻度，右侧是节点卡片。
  只按月份分组、不按星期铺日历：赛事节点是稀疏事件，日历格子会留下一大片空格。
-->
<template>
  <div class="rail">
    <div v-if="!groups.length" class="rail__empty">
      <p class="rail__emptyTitle">还没有可确认的赛程节点</p>
      <p class="rail__emptyHint">先在「信息源」里一键铺开官方入口，再点「采集全部」；抽不到日期的一律不推测，会单独列在末尾待核对。</p>
    </div>

    <section v-for="group in groups" :key="group.key" class="rail__group">
      <header class="rail__month">
        <span class="rail__label">{{ group.label }}</span>
        <span class="rail__count">{{ group.nodes.length }} 个节点</span>
      </header>
      <ol class="rail__list">
        <li v-for="node in group.nodes" :key="node.id" class="rail__item">
          <span class="rail__dot" :class="{ 'rail__dot--warn': !node.date }" aria-hidden="true" />
          <NodeCard :node="node" />
        </li>
      </ol>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { CompNode } from '../../../app/api-client.ts';
import NodeCard from './NodeCard.vue';

const props = defineProps<{ nodes: CompNode[] }>();

interface Group { key: string; label: string; nodes: CompNode[] }

/** 有日期的按月正序；没有日期的统一落到最后一组，避免「未知时间」混进时间顺序里 */
const groups = computed<Group[]>(() => {
  const dated = props.nodes.filter((n) => n.date);
  const undated = props.nodes.filter((n) => !n.date);
  const buckets = new Map<string, CompNode[]>();
  for (const node of [...dated].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))) {
    const key = (node.date ?? '').slice(0, 7);
    buckets.set(key, [...(buckets.get(key) ?? []), node]);
  }
  const out: Group[] = [...buckets.entries()].map(([key, nodes]) => ({
    key,
    label: key.slice(0, 4) + ' 年 ' + key.slice(5, 7) + ' 月',
    nodes,
  }));
  if (undated.length) out.push({ key: 'tbd', label: '日期待核对', nodes: undated });
  return out;
});
</script>

<style scoped>
.rail { display: grid; gap: var(--space-5); }
.rail__empty { padding: var(--space-6); border: 1px dashed var(--color-border-strong); border-radius: var(--radius-md); text-align: center; }
.rail__emptyTitle { font-size: var(--font-size-base); }
.rail__emptyHint { margin-top: var(--space-2); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.rail__group { display: grid; gap: var(--space-3); }
.rail__month { display: flex; align-items: baseline; gap: var(--space-3); }
.rail__label { font-size: var(--font-size-sm); font-weight: var(--font-weight-medium); }
.rail__count { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.rail__list { display: grid; gap: var(--space-3); margin: 0; padding: 0 0 0 var(--space-4); list-style: none; border-left: 1px solid var(--color-border); }
.rail__item { position: relative; }
.rail__dot {
  position: absolute; left: calc(-1 * var(--space-4) - 4px); top: 18px; width: 7px; height: 7px;
  border-radius: 50%; background: var(--color-primary); box-shadow: 0 0 0 3px var(--color-bg);
}
.rail__dot--warn { background: var(--color-warning); }
</style>