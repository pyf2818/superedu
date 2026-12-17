<!-- 时间线：任务关键节点（提交/汇总/核对/确认/审计）按发生顺序展示，替代日志堆砌 -->
<template>
  <ol class="tl">
    <li v-for="(item, i) in items" :key="i" class="tl__item" :class="'tl__item--' + (item.tone ?? 'info')">
      <span class="tl__dot" aria-hidden="true"></span>
      <div class="tl__body">
        <p class="tl__title">{{ item.title }}</p>
        <p v-if="item.meta" class="tl__meta">{{ item.meta }}</p>
      </div>
    </li>
  </ol>
  <p v-if="!items.length" class="tl__empty">{{ empty }}</p>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  items: Array<{ title: string; meta?: string; tone?: 'info' | 'success' | 'warning' | 'danger' }>;
  empty?: string;
}>(), { empty: '暂无节点' });
</script>

<style scoped>
.tl { display: grid; gap: var(--space-3); margin: 0; padding: 0; list-style: none; }
.tl__item { position: relative; display: grid; grid-template-columns: 12px minmax(0, 1fr); gap: var(--space-2); }
.tl__item::before { content: ''; position: absolute; left: 5px; top: 14px; bottom: -14px; width: 1px; background: var(--color-border); }
.tl__item:last-child::before { display: none; }
.tl__dot { width: 10px; height: 10px; margin-top: 3px; border-radius: 50%; background: var(--color-primary); }
.tl__item--success .tl__dot { background: var(--color-success); }
.tl__item--warning .tl__dot { background: var(--color-warning); }
.tl__item--danger .tl__dot { background: var(--color-danger); }
.tl__title { font-size: var(--font-size-sm); color: var(--color-text-primary); }
.tl__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); word-break: break-word; }
.tl__empty { color: var(--color-text-tertiary); font-size: var(--font-size-sm); }
</style>
