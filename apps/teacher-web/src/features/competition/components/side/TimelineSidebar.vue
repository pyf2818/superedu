<!--
  竞赛右侧栏：上半是联网检索（找到候选官方入口），下半是分门别类的赛程时间线。
  时间线用行而不是卡片：一屏能扫到更多节点，点任意一行在浮层里看原文证据。
-->
<template>
  <div class="side">
    <SideSearchPanel @changed="(message) => emit('changed', message)" />

    <section class="side__block">
      <header class="side__head">
        <span class="side__label">赛程时间线</span>
        <span class="side__hint">{{ nodes.length }} 个节点<template v-if="needsReview"> · {{ needsReview }} 待核对</template></span>
      </header>

      <div class="chips">
        <button
          v-for="chip in chips"
          :key="chip.key"
          type="button"
          class="chip"
          :class="{ 'chip--on': activeCat === chip.key }"
          @click="activeCat = chip.key"
        >{{ chip.label }}<span class="chip__n">{{ chip.count }}</span></button>
      </div>

      <p v-if="!visible.length" class="side__empty">
        还没有{{ activeCat === '全部' ? '' : activeCat }}节点。先在上方检索加入一个源，或到「信息源」铺开官方入口，再点采集。
      </p>

      <ol class="tl">
        <li v-for="group in groups" :key="group.key" class="tl__group">
          <p class="tl__month">{{ group.label }}<span>{{ group.nodes.length }}</span></p>
          <button
            v-for="node in group.nodes"
            :key="node.id"
            type="button"
            class="tl__row"
            :class="{ 'tl__row--tbd': !node.date }"
            :title="node.title"
            @click="emit('open', node)"
          >
            <span class="tl__date">{{ node.date ? node.date.slice(5) : '—' }}</span>
            <span class="tl__cat" :data-cat="node.category">{{ node.category }}</span>
            <span class="tl__title">{{ node.title }}</span>
          </button>
        </li>
      </ol>
    </section>

    <footer class="side__foot">
      <button type="button" class="side__collect" :disabled="busy" @click="emit('collect')">
        {{ busy ? '采集中…' : '采集全部源' }}
      </button>
      <span class="side__stamp">{{ lastRunText }}</span>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { CompNode } from '../../../../app/api-client.ts';
import SideSearchPanel from './SideSearchPanel.vue';

const props = defineProps<{ nodes: CompNode[]; needsReview: number; lastRunAt: string; busy: boolean }>();
const emit = defineEmits<{ open: [node: CompNode]; collect: []; changed: [message: string] }>();

const activeCat = ref('全部');
const CATS = ['规程', '报名', '材料', '比赛', '公示', '其他'];

const chips = computed(() => {
  const counts = new Map<string, number>();
  for (const node of props.nodes) counts.set(node.category, (counts.get(node.category) ?? 0) + 1);
  const list = CATS.filter((cat) => counts.has(cat)).map((cat) => ({ key: cat, label: cat, count: counts.get(cat) ?? 0 }));
  return [{ key: '全部', label: '全部', count: props.nodes.length }, ...list];
});

const visible = computed(() => (activeCat.value === '全部' ? props.nodes : props.nodes.filter((n) => n.category === activeCat.value)));

interface Group { key: string; label: string; nodes: CompNode[] }
/** 有日期的按月正序；没日期的统一落到最后一组「日期待核对」，不混进时间顺序 */
const groups = computed<Group[]>(() => {
  const dated = visible.value.filter((n) => n.date);
  const undated = visible.value.filter((n) => !n.date);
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

const lastRunText = computed(() => (props.lastRunAt ? '上次采集 ' + props.lastRunAt.slice(0, 16).replace('T', ' ') : '尚未采集'));
</script>

<style scoped>
.side { display: flex; flex-direction: column; gap: var(--space-3); flex: 1 1 auto; min-height: 0; }
.side__block { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.side__head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.side__label { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--color-text-secondary); }
.side__hint { font-size: 11px; color: var(--color-text-tertiary); }
.side__empty { margin: 0; font-size: 11px; line-height: 1.7; color: var(--color-text-tertiary); }

.chips { display: flex; flex-wrap: wrap; gap: 4px; }
.chip {
  display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: var(--radius-full);
  border: 1px solid var(--color-border); background: transparent; color: var(--color-text-secondary);
  font-size: 11px; cursor: pointer;
}
.chip--on { border-color: var(--color-primary); color: var(--color-primary); background: var(--color-primary-soft); }
.chip__n { font-family: var(--font-family-mono); font-size: 10px; color: var(--color-text-tertiary); }

.tl { list-style: none; margin: 0; padding: 0; overflow-y: auto; min-height: 0; flex: 1; }
.tl__group + .tl__group { margin-top: 10px; }
.tl__month {
  display: flex; justify-content: space-between; margin: 0 0 2px; padding: 2px 0;
  font-size: 10px; letter-spacing: .06em; color: var(--color-text-tertiary); border-bottom: 1px dashed var(--color-border);
}
.tl__row {
  display: grid; grid-template-columns: 42px 34px minmax(0, 1fr); align-items: baseline; gap: 6px;
  width: 100%; padding: 4px; border: none; border-radius: var(--radius-xs); background: transparent;
  text-align: left; cursor: pointer;
}
.tl__row:hover { background: var(--color-surface-hover); }
.tl__date { font-family: var(--font-family-mono); font-size: 11px; color: var(--color-text-secondary); }
.tl__cat { font-size: 10px; color: var(--color-text-tertiary); }
.tl__cat[data-cat='报名'] { color: var(--color-primary); }
.tl__cat[data-cat='比赛'] { color: var(--color-info); }
.tl__cat[data-cat='材料'] { color: var(--color-warning); }
.tl__title {
  font-size: var(--font-size-xs); line-height: 1.45; color: var(--color-text-primary);
  /* 赛程标题普遍很长：给两行，比截成「关于召开2026年度福建省职业…」更有用 */
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.tl__row--tbd .tl__date { color: var(--color-warning); }
.tl__row--tbd .tl__title { color: var(--color-text-secondary); }

.side__foot { display: flex; align-items: center; gap: 8px; padding-top: 8px; border-top: 1px solid var(--color-border); flex: none; }
.side__collect {
  height: 26px; padding: 0 12px; border-radius: var(--radius-full); border: 1px solid var(--color-border-strong);
  background: transparent; color: var(--color-text-primary); font-size: 11px; cursor: pointer;
}
.side__collect:hover:not(:disabled) { border-color: var(--color-primary); color: var(--color-primary); }
.side__collect:disabled { opacity: .5; cursor: default; }
.side__stamp { font-size: 10px; color: var(--color-text-tertiary); font-family: var(--font-family-mono); }
</style>