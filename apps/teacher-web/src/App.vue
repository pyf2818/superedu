<template>
  <div v-if="!authReady" class="boot">正在校验会话…</div>
  <LoginView v-else-if="!session" />
  <AppShell v-else :brand="brand" :nav-groups="navGroups" :user="currentUser">
    <template #topbar-actions>
      <AppIconButton name="search" label="搜索" />
      <AppIconButton name="bell" label="通知" />
      <AppButton variant="outline" size="sm" icon="nib">模型与算力</AppButton>
      <AppButton variant="ghost" size="sm" @click="signOut">退出登录</AppButton>
    </template>
    <template #sidebar-sessions>
      <SessionList :items="recentSessions" />
    </template>
    <RouterView />
  </AppShell>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { RouterView } from 'vue-router';
import { AppButton, AppIconButton, AppShell } from '@superedu/ui';
import { brand, navGroups } from './app/navigation.ts';
import { recentSessions } from './app/session.ts';
import { authReady, bindUnauthorized, loadSession, session, signOut, userLabel } from './app/auth.ts';
import LoginView from './app/LoginView.vue';
import SessionList from './features/home/components/SessionList.vue';

// 先绑定 401 回登录页，再拉会话：顺序反了会让首个 401 丢失
bindUnauthorized();
onMounted(loadSession);

const currentUser = computed(() => ({ ...userLabel(session.value), unread: 2 }));
</script>

<style scoped>
.boot { display: grid; place-items: center; min-height: 100vh; color: var(--color-text-tertiary); font-size: var(--font-size-sm); }
</style>