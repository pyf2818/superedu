<template>
  <div class="user" :class="{ 'user--collapsed': collapsed }">
    <div class="user__avatar">
      <img v-if="user.avatarUrl" :src="user.avatarUrl" alt="" />
      <span v-else>{{ initial }}</span>
      <em v-if="user.unread" class="user__dot">{{ user.unread }}</em>
    </div>
    <div v-if="!collapsed" class="user__meta">
      <strong>{{ user.name }}</strong>
      <span>{{ user.subLabel }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { SidebarUserShape } from './nav-types.ts';

const props = withDefaults(defineProps<{ user: SidebarUserShape; collapsed?: boolean }>(), { collapsed: false });
const initial = computed(() => props.user.name.slice(0, 1));
</script>

<style scoped>
.user { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-3); }
.user--collapsed { justify-content: center; padding: var(--space-2) 0; }
.user__avatar {
  position: relative; display: grid; place-items: center;
  width: var(--avatar-size); height: var(--avatar-size); flex: none;
  border-radius: var(--radius-full); background: var(--color-primary);
  color: var(--color-on-primary); font-size: var(--font-size-sm); overflow: hidden;
}
.user__avatar img { width: 100%; height: 100%; object-fit: cover; }
.user__dot {
  position: absolute; top: -4px; right: -4px; min-width: 16px; height: 16px; padding: 0 4px;
  border-radius: var(--radius-full); background: var(--color-danger); color: #fff;
  font-size: 10px; font-style: normal; line-height: 16px; text-align: center;
}
.user__meta { display: flex; flex-direction: column; min-width: 0; }
.user__meta strong { font-size: var(--font-size-base); font-weight: var(--font-weight-medium); }
.user__meta span { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
