<template>
  <ul class="nav-list">
    <li v-for="group in groups" :key="group.key">
      <button
        v-if="group.collapsible && !collapsed"
        class="nav-group"
        type="button"
        @click="toggle(group.key)"
      >
        <AppIcon :name="isOpen(group.key) ? 'chevronDown' : 'chevronRight'" :size="14" />
        <span>{{ group.label }}</span>
      </button>
      <ul v-show="!group.collapsible || collapsed || isOpen(group.key)">
        <li v-for="item in group.items" :key="item.key">
          <AppNavItem :item="item" :collapsed="collapsed" />
        </li>
      </ul>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import AppIcon from '../primitives/AppIcon.vue';
import AppNavItem from './AppNavItem.vue';
import type { NavGroupShape } from './nav-types.ts';

withDefaults(defineProps<{ groups: NavGroupShape[]; collapsed?: boolean }>(), { collapsed: false });

const open = ref<Record<string, boolean>>({});
function isOpen(key: string): boolean {
  return open.value[key] !== false;
}
function toggle(key: string): void {
  open.value = { ...open.value, [key]: !isOpen(key) };
}
</script>

<style scoped>
.nav-list { display: flex; flex-direction: column; gap: 2px; }
.nav-group {
  display: flex; align-items: center; gap: var(--space-2);
  width: 100%; height: var(--nav-item-height); padding: 0 var(--space-3);
  border: 0; background: transparent; cursor: pointer;
  color: var(--color-text-tertiary); font-size: var(--font-size-sm);
}
.nav-group:hover { color: var(--color-text-primary); }
</style>
