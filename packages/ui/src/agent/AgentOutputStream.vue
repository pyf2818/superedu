<template>
  <section class="stream" :class="{ 'stream--live': live }">
    <header class="stream__head">
      <h3 class="stream__title">{{ title }}</h3>
      <span class="stream__state">{{ live ? '生成中…' : text ? '已结束' : '未开始' }}</span>
    </header>
    <p v-if="!text" class="stream__empty">模型输出将在这里逐字显示。</p>
    <pre v-else class="stream__text">{{ text }}</pre>
  </section>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ text: string; live?: boolean; title?: string }>(), {
  title: '模型输出',
  live: false,
});
</script>

<style scoped>
.stream { display: grid; gap: var(--space-2); }
.stream__head { display: flex; align-items: baseline; justify-content: space-between; }
.stream__title { font-size: var(--font-size-base); font-weight: var(--font-weight-semibold); }
.stream__state { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.stream--live .stream__state { color: var(--color-primary); }
.stream__empty { font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.stream__text {
  margin: 0; padding: var(--space-3); max-height: 240px; overflow: auto;
  background: var(--color-code-bg); border-radius: var(--radius-sm);
  font-family: var(--font-family-mono, ui-monospace, monospace);
  font-size: var(--font-size-sm); white-space: pre-wrap; word-break: break-word;
}
</style>
