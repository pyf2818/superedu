<template>
  <div class="sessions">
    <p class="sessions__title">最近会话</p>
    <RouterLink v-for="item in items" :key="item.id" class="session" :to="item.to">
      <span class="session__title">{{ item.title }}</span>
      <span class="session__time">{{ item.time }}</span>
    </RouterLink>
  </div>
</template>

<script setup lang="ts">
import { RouterLink } from 'vue-router';
import type { RecentSession } from '../../../app/session.ts';

defineProps<{ items: RecentSession[] }>();
</script>

<style scoped>
.sessions { display: flex; flex-direction: column; gap: 2px; padding-top: var(--space-2); }
.sessions__title { padding: 0 var(--space-3) var(--space-2); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.session { display: flex; flex-direction: column; padding: var(--space-2) var(--space-3); border-radius: var(--radius-sm); }
.session:hover { background: var(--color-sidebar-hover); }
.session__title { font-size: var(--font-size-base); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.session__time { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
