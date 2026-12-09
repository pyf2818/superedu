<template>
  <div class="page">
    <header class="page__head">
      <div>
        <h1 class="page__title">{{ title }}</h1>
        <p v-if="description" class="page__desc">{{ description }}</p>
      </div>
      <div class="page__actions"><slot name="actions" /></div>
    </header>
    <div class="page__body" :class="{ 'page__body--narrow': narrow }"><slot /></div>
  </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ title: string; description?: string; narrow?: boolean }>(), {
  description: '',
  narrow: false,
});
</script>

<style scoped>
.page { padding: var(--space-6) var(--space-6) var(--space-12, 48px); }
/* 头部允许换行、标题可收缩：避免右上角的长状态标签把标题挤成一列并顶出横向滚动条 */
.page__head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-4); margin-bottom: var(--space-5); flex-wrap: wrap; }
.page__head > * { min-width: 0; }
.page__title { font-size: var(--font-size-2xl); font-weight: var(--font-weight-bold); }
.page__desc { margin-top: var(--space-1, 4px); color: var(--color-text-secondary); }
.page__actions { display: flex; align-items: center; gap: var(--space-2); flex: none; flex-wrap: wrap; }
.page__body { display: grid; gap: var(--space-5); }
/* grid 子项默认 min-width:auto，会把内部网格（如卡片列）的 min-content 撑到父容器之外；
   统一收敛为 0，让内部网格按真实可用宽度算列数，横向滚动交给内部容器自己处理 */
.page__body > * { min-width: 0; }
.page__body--narrow { max-width: var(--layout-content-max); margin: 0 auto; }
</style>
