<!-- 运行中排队的消息：本轮结束自动发送，可单条撤回或整队清空 -->
<template>
  <div v-if="items.length" class="cqueue">
    <span class="cqueue__tip">排队 {{ items.length }} 条 · 本轮结束自动发送</span>
    <span v-for="(text, i) in items" :key="i" class="cqueue__item" :title="text">
      <span class="cqueue__text">{{ text }}</span>
      <button type="button" class="cqueue__x" title="撤回这条" @click="emit('drop', i)">×</button>
    </span>
    <button type="button" class="cqueue__clear" @click="emit('clear')">清空排队</button>
  </div>
</template>

<script setup lang="ts">
defineProps<{ items: string[] }>();
const emit = defineEmits<{ drop: [index: number]; clear: [] }>();
</script>

<style scoped>
.cqueue { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 0 2px 6px; }
.cqueue__tip { font-size: 11px; color: var(--color-text-tertiary); }
.cqueue__item {
  display: inline-flex; align-items: center; gap: 4px; max-width: 260px; padding: 2px 4px 2px 8px;
  font-size: var(--font-size-xs); color: var(--color-text-secondary);
  background: var(--color-surface-hover); border: 1px solid var(--color-border); border-radius: var(--radius-full);
}
.cqueue__text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cqueue__x {
  flex: none; width: 16px; height: 16px; line-height: 1; font-size: 12px; cursor: pointer;
  color: var(--color-text-tertiary); background: transparent; border: 0; border-radius: var(--radius-full);
}
.cqueue__x:hover { color: var(--color-danger); }
.cqueue__clear {
  padding: 2px 8px; font-size: 11px; cursor: pointer; color: var(--color-text-tertiary);
  background: transparent; border: 1px solid var(--color-border); border-radius: var(--radius-full);
}
.cqueue__clear:hover { color: var(--color-primary); border-color: var(--color-primary); }
</style>
