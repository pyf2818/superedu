<template>
  <div class="shell" :class="{ 'shell--collapsed': collapsed }">
    <AppTopBar :brand="brand" @toggle-sidebar="toggle">
      <template #actions><slot name="topbar-actions" /></template>
    </AppTopBar>
    <AppSidebar :groups="navGroups" :user="user" :collapsed="collapsed">
      <template v-if="$slots['sidebar-partners']" #partners><slot name="sidebar-partners" /></template>
      <template v-if="$slots['sidebar-sessions']" #sessions><slot name="sidebar-sessions" /></template>
    </AppSidebar>
    <main class="shell__main"><slot /></main>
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

function readCollapsed(): boolean {
  if (window.innerWidth < 1000) return true;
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
  background-color: var(--color-bg);
  /* 三层背景：壁纸在最下、遮罩压在上面保住文字对比度、环境光保持原来的尺寸 */
  background-image: var(--app-wallpaper-veil, transparent), var(--app-wallpaper, none), var(--color-ambient-glow);
  background-size: cover, cover, auto;
  background-position: center, center, center;
  background-repeat: no-repeat, no-repeat, no-repeat;
}
.shell--collapsed { grid-template-columns: var(--layout-sidebar-collapsed) minmax(0, 1fr); }
.shell__main { grid-area: main; min-width: 0; min-height: 0; overflow-y: auto; }
</style>
