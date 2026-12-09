<template>
  <div v-if="!authReady" class="boot">正在校验会话…</div>
  <LoginView v-else-if="!session" />
  <AppShell v-else :brand="brand" :nav-groups="navGroups" :user="currentUser">
    <template #topbar-actions>
      <AppButton variant="ghost" size="sm" @click="signOut">退出登录</AppButton>
    </template>
    <RouterView />
  </AppShell>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { RouterView } from 'vue-router';
import { AppButton, AppShell, type NavGroupShape } from '@superedu/ui';
import { authReady, bindUnauthorized, loadSession, session, signOut, userLabel } from './app/auth.ts';
import LoginView from './app/LoginView.vue';

const brand = { mark: '管', name: '教学工作站 · 管理端' };
const navGroups: NavGroupShape[] = [
  {
    key: 'system',
    label: '系统',
    items: [
      { key: 'dashboard', label: '治理看板', icon: 'chart', to: '/' },
      { key: 'org', label: '组织与成员', icon: 'user', to: '/org' },
      { key: 'safety', label: '内容安全', icon: 'shield', to: '/safety' },
      { key: 'audit', label: '审计与合规', icon: 'shield', to: '/audit' },
      { key: 'usage', label: '成本与用量', icon: 'history', to: '/usage' },
    ],
  },
];

bindUnauthorized();
onMounted(loadSession);

const currentUser = computed(() => userLabel(session.value));
</script>

<style scoped>
.boot { display: grid; place-items: center; min-height: 100vh; color: var(--color-text-tertiary); font-size: var(--font-size-sm); }
</style>