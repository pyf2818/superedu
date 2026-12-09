<template>
  <aside class="side" :class="{ 'side--collapsed': collapsed }">
    <nav class="side__nav"><AppNavList :groups="groups" :collapsed="collapsed" /></nav>
    <div class="side__extra">
      <slot name="sessions" />
    </div>
    <div class="side__foot"><AppUserCard :user="user" :collapsed="collapsed" /></div>
  </aside>
</template>

<script setup lang="ts">
import AppNavList from './AppNavList.vue';
import AppUserCard from './AppUserCard.vue';
import type { NavGroupShape, SidebarUserShape } from './nav-types.ts';

withDefaults(defineProps<{ groups: NavGroupShape[]; user: SidebarUserShape; collapsed?: boolean }>(), {
  collapsed: false,
});
</script>

<style scoped>
.side {
  grid-area: side; display: flex; flex-direction: column; min-height: 0;
  background: var(--color-sidebar); border-right: 1px solid var(--color-border);
}
.side__nav { flex: none; padding: var(--space-2) var(--space-2) var(--space-3); overflow-y: auto; }
.side__extra { flex: 1; min-height: 0; overflow-y: auto; padding: 0 var(--space-2) var(--space-2); }
.side__foot { flex: none; border-top: 1px solid var(--color-border); }
</style>
