<template>
  <div class="shell" :class="{ 'shell--collapsed': collapsed }">
    <AppTopBar :brand="brand" @toggle-sidebar="toggle">
      <template #actions><slot name="topbar-actions" /></template>
    </AppTopBar>
    <AppSidebar :groups="navGroups" :user="user" :collapsed="collapsed">
      <template #sessions><slot name="sidebar-sessions" /></template>
    </AppSidebar>
    <main class="shell__main"><slot /></main>
    <aside v-if="$slots.context" class="shell__context" :class="{ 'shell__context--hidden': !contextOpen }">
      <slot name="context" />
    </aside>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import AppTopBar from './AppTopBar.vue';
import AppSidebar from './AppSidebar.vue';
import type { NavGroupShape, SidebarUserShape } from './nav-types.ts';

const props = withDefaults(defineProps<{
  brand: { mark: string; name: string; badge?: string };
  navGroups: NavGroupShape[];
  user: SidebarUserShape;
  storageKey?: string;
}>(), { storageKey: 'superedu-sidebar' });

const collapsed = ref(readCollapsed());
const contextOpen = ref(true);

function readCollapsed(): boolean {
  try { return localStorage.getItem(props.storageKey) === '1'; } catch { return false; }
}
function toggle(): void {
  collapsed.value = !collapsed.value;
  try { localStorage.setItem(props.storageKey, collapsed.value ? '1' : '0'); } catch { /* noop */ }
}
</script>

<style scoped>
.shell {
  display: grid; height: 100vh; min-height: 0;
  grid-template-columns: var(--layout-sidebar) minmax(0, 1fr);
  grid-template-rows: var(--layout-topbar) minmax(0, 1fr);
  grid-template-areas: "top top" "side main";
  background: var(--color-bg);
}
.shell--collapsed { grid-template-columns: var(--layout-sidebar-collapsed) minmax(0, 1fr); }
.shell__main { grid-area: main; min-width: 0; min-height: 0; overflow-y: auto; }
.shell__context {
  grid-area: main; justify-self: end; width: var(--layout-context-panel);
  border-left: 1px solid var(--color-border); background: var(--color-bg-elevated);
  overflow-y: auto;
}
.shell__context--hidden { display: none; }
</style>
