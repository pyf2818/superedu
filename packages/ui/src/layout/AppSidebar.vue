<template>
  <aside class="side" :class="{ 'side--collapsed': collapsed }">
    <div class="side__scroll">
      <nav class="side__nav"><AppNavList :groups="groups" :collapsed="collapsed" /></nav>
      <div v-if="!collapsed && $slots.partners" class="side__section">
        <slot name="partners" />
      </div>
      <div v-if="!collapsed && $slots.sessions" class="side__section">
        <slot name="sessions" />
      </div>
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
.side__scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: var(--space-2) var(--space-2) var(--space-3); display: flex; flex-direction: column; gap: var(--space-3); }
.side__nav { flex: none; }
.side__section { flex: none; border-top: 1px solid var(--color-border); padding-top: var(--space-2); }
.side__foot { flex: none; border-top: 1px solid var(--color-border); }
</style>
