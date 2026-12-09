<template>
  <div class="chips" role="tablist">
    <button
      v-for="item in items"
      :key="item.key"
      class="chip"
      :class="{ 'chip--active': item.key === modelValue }"
      type="button"
      role="tab"
      :aria-selected="item.key === modelValue"
      @click="$emit('update:modelValue', item.key)"
    >
      <AppIcon v-if="item.icon" :name="item.icon" :size="15" />
      <span>{{ item.label }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import AppIcon from '../primitives/AppIcon.vue';
import type { IconName } from '../icons/icon-paths.ts';

export interface ModeChip { key: string; label: string; icon?: IconName }

defineProps<{ items: readonly ModeChip[]; modelValue: string }>();
defineEmits<{ 'update:modelValue': [value: string] }>();
</script>

<style scoped>
.chips { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.chip {
  display: inline-flex; align-items: center; gap: var(--space-2);
  flex: 0 0 auto; white-space: nowrap;
  height: var(--chip-height); padding: 0 var(--chip-padding);
  border: 1px solid var(--color-border); border-radius: var(--chip-radius);
  background: var(--color-surface); color: var(--color-text-secondary);
  font-size: var(--font-size-base); cursor: pointer;
  transition: background var(--duration-fast) ease, color var(--duration-fast) ease, border-color var(--duration-fast) ease;
}
.chip:hover { border-color: var(--color-primary); color: var(--color-text-primary); }
.chip--active {
  background: var(--color-primary-soft); border-color: var(--color-primary);
  color: var(--color-primary); font-weight: var(--font-weight-medium);
}
</style>
