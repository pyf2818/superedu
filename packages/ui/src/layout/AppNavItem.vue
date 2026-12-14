<template>
  <RouterLink
    class="nav-item"
    :class="{ 'nav-item--collapsed': collapsed, 'nav-item--primary': item.primary }"
    :to="item.to"
    :title="item.label"
  >
    <AppIcon class="nav-item__icon" :name="item.icon" :size="16" />
    <span v-if="!collapsed" class="nav-item__label">{{ item.label }}</span>
    <span v-if="!collapsed && item.badge" class="nav-item__badge">{{ item.badge }}</span>
  </RouterLink>
</template>

<script setup lang="ts">
import { RouterLink } from 'vue-router';
import AppIcon from '../primitives/AppIcon.vue';
import type { NavItemShape } from './nav-types.ts';

withDefaults(defineProps<{ item: NavItemShape; collapsed?: boolean }>(), { collapsed: false });
</script>

<style scoped>
.nav-item {
  display: flex; align-items: center; gap: var(--space-3);
  height: var(--nav-item-height); padding: 0 var(--space-3);
  border-radius: var(--radius-md);
  color: var(--color-text-secondary); font-size: var(--font-size-sm);
  transition: background var(--duration-fast) ease, color var(--duration-fast) ease;
}
.nav-item:hover { background: var(--color-sidebar-hover); color: var(--color-text-primary); }
.nav-item--primary { background: var(--color-primary-soft); color: var(--color-primary); font-weight: var(--font-weight-medium); }
.nav-item--collapsed { justify-content: center; padding: 0; }
.nav-item__label { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nav-item__badge {
  padding: 1px 6px; border-radius: var(--radius-full);
  background: var(--color-surface); border: 1px solid var(--color-border);
  font-size: 11px; color: var(--color-text-tertiary);
}
:deep(.router-link-active.nav-item), .nav-item.router-link-active {
  background: var(--color-sidebar-active); color: var(--color-text-primary);
  font-weight: var(--font-weight-medium);
}
</style>
