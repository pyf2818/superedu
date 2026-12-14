<!--
  右栏：赛程时间线与赛事图鉴两个视图。
  为什么不堆在页面中间：中间是工作空间（对话与产物），图鉴是参考资料，放右侧按需展开。
-->
<template>
  <div class="side">
    <div class="side__tabs" role="tablist">
      <button
        type="button" class="side__tab" role="tab" :aria-selected="tab === 'timeline'"
        :class="{ 'is-on': tab === 'timeline' }" @click="tab = 'timeline'"
      >
        赛程时间线
      </button>
      <button
        type="button" class="side__tab" role="tab" :aria-selected="tab === 'hub'"
        :class="{ 'is-on': tab === 'hub' }" @click="tab = 'hub'"
      >
        赛事图鉴
      </button>
    </div>
    <TimelineSidebar
      v-if="tab === 'timeline'"
      :nodes="nodes"
      :needs-review="needsReview"
      :last-run-at="lastRunAt"
      :busy="busy"
      @open="$emit('open', $event)"
      @collect="$emit('collect')"
      @changed="$emit('changed', $event)"
    />
    <HubPanel v-else @ask="$emit('ask', $event)" />
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import TimelineSidebar from './TimelineSidebar.vue';
import HubPanel from './HubPanel.vue';
import type { CompNode } from '../../../../app/api-client.ts';

withDefaults(defineProps<{
  nodes: CompNode[];
  needsReview: number;
  lastRunAt: string;
  busy: boolean;
}>(), { nodes: () => [], needsReview: 0, lastRunAt: '', busy: false });

defineEmits<{
  open: [node: CompNode];
  collect: [];
  changed: [message: string];
  ask: [text: string];
}>();

const tab = ref<'timeline' | 'hub'>('timeline');
</script>

<style scoped>
.side { display: flex; flex-direction: column; gap: 8px; min-height: 0; height: 100%; }
.side__tabs { display: flex; gap: 6px; flex: none; }
.side__tab {
  flex: 1 1 0; height: 28px; border: 1px solid var(--color-border); border-radius: var(--radius-full);
  background: transparent; color: var(--color-text-tertiary); font-size: var(--font-size-xs); cursor: pointer;
}
.side__tab:hover { color: var(--color-text-secondary); border-color: var(--color-border-strong); }
.side__tab.is-on { color: var(--color-text-primary); border-color: var(--color-accent); background: var(--color-accent-soft); }
</style>