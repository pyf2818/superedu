<template>
  <button class="icon-btn" type="button" :title="label" :aria-label="label" @click="$emit('click')">
    <AppIcon :name="name" :size="size" />
  </button>
</template>

<script setup lang="ts">
import AppIcon from './AppIcon.vue';
import type { IconName } from '../icons/icon-paths.ts';

withDefaults(defineProps<{ name: IconName; label: string; size?: number }>(), { size: 17 });
defineEmits<{ click: [] }>();
</script>

<style scoped>
.icon-btn {
  display: grid; place-items: center; width: 32px; height: 32px;
  border: 0; border-radius: var(--radius-sm); background: transparent;
  color: var(--color-text-secondary); cursor: pointer;
  transition: background var(--duration-fast) ease, color var(--duration-fast) ease;
}
.icon-btn:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
</style>
