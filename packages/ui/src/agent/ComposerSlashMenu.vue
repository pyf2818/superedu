<template>
  <div v-if="items.length" class="slash">
    <p class="slash__head">{{ mode === 'slash' ? '快捷指令（/）· ↑↓ 选择 · Enter 确认' : '引入上下文（@）' }}</p>
    <button
      v-for="(item, i) in items"
      :key="item.trigger + i"
      type="button"
      class="slash__row"
      :class="{ 'is-on': i === active }"
      @click="emit('pick', item)"
    >
      <span class="slash__key">{{ item.trigger }}</span>
      <span class="slash__label">{{ item.label }}</span>
      <span class="slash__desc">{{ item.desc }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import type { QuickInsertItem } from './slash-items.ts';

withDefaults(defineProps<{ mode: 'slash' | 'at'; items: QuickInsertItem[]; active?: number }>(), { active: 0 });
const emit = defineEmits<{ pick: [item: QuickInsertItem] }>();
</script>

<style scoped>
.slash {
  position: absolute; left: 10px; right: 10px; bottom: calc(100% + 6px); z-index: 8;
  display: grid; gap: 2px; padding: 8px;
  border: 1px solid var(--color-border-strong); border-radius: var(--radius-md);
  background: var(--color-glass-surface); backdrop-filter: blur(18px);
  box-shadow: var(--shadow-pop);
}
.slash__head { margin: 0 0 4px; padding: 0 6px; font-size: 11px; color: var(--color-text-tertiary); }
.slash__row {
  display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 10px;
  padding: 6px 8px; border: 0; border-radius: var(--radius-sm); background: transparent;
  cursor: pointer; text-align: left;
}
.slash__row:hover, .slash__row.is-on { background: var(--color-surface-hover); }
.slash__key { font-family: var(--font-family-mono); font-size: var(--font-size-xs); color: var(--color-accent); }
.slash__label { font-size: var(--font-size-xs); color: var(--color-text-primary); font-weight: var(--font-weight-medium); }
.slash__desc { font-size: 11px; color: var(--color-text-tertiary); }
</style>
