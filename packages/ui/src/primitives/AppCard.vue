<template>
  <section class="card">
    <header v-if="title || $slots.actions" class="card__head">
      <div class="card__titles">
        <h3 class="card__title">{{ title }}</h3>
        <p v-if="description" class="card__desc">{{ description }}</p>
      </div>
      <div class="card__actions"><slot name="actions" /></div>
    </header>
    <div class="card__body"><slot /></div>
  </section>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ title?: string; description?: string }>(), { title: '', description: '' });
</script>

<style scoped>
/*
 * 平面分节样式：不给每块内容套方框。
 * 结构靠「一条细横线 + 留白 + 字重层级」建立，不再靠边框、底色和投影堆卡片。
 * 组件名保持 AppCard 是为了 27 个调用点零改动，视觉语义已从「卡片」变成「小节」。
 */
.card {
  background: transparent;
  border: 0;
  border-top: 1px solid var(--color-border);
  border-radius: 0;
  box-shadow: none;
  padding: var(--space-4) 0 0;
  /* 卡片常被放进 grid/flex：默认 min-width:auto 会让内部宽表格把整页顶出横向滚动条 */
  min-width: 0;
}
.card:first-child { border-top-color: transparent; padding-top: 0; }
.card__head {
  display: flex; align-items: baseline; justify-content: space-between;
  gap: var(--space-4); margin-bottom: var(--space-3);
}
.card__titles { min-width: 0; }
.card__title {
  font-size: var(--font-size-base); font-weight: var(--font-weight-semibold);
  letter-spacing: 0.01em;
}
.card__desc {
  margin-top: 3px; font-size: var(--font-size-xs);
  color: var(--color-text-tertiary); line-height: 1.5;
}
.card__actions { display: flex; align-items: center; gap: var(--space-2); flex: 0 0 auto; }
</style>