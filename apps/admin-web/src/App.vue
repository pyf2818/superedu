<template>
  <div v-if="!authReady" class="boot">正在校验会话…</div>
  <LoginView v-else-if="!session" />
  <AppShell v-else :brand="brand" :nav-groups="navGroups" :user="currentUser"
    @logout="signOut" @switch-account="onSwitchAccount" @open-settings="openSettings">
    <template #topbar-actions>
      <AppButton variant="ghost" size="sm" @click="signOut">退出登录</AppButton>
    </template>
    <RouterView />
  </AppShell>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { RouterView, useRouter } from 'vue-router';
import { AppButton, AppShell, type NavGroupShape } from '@superedu/ui';
import { fetchPrefs, roleLabel, wallpaperCss } from '@superedu/sdk';
import { applyWallpaper, avatarUrl, initAvatar } from '@superedu/ui';
import { authReady, bindUnauthorized, loadSession, session, signOut, userLabel } from './app/auth.ts';
import LoginView from './app/LoginView.vue';

const router = useRouter();
const brand = { mark: '管', name: '教学工作站 · 管理端' };
const navGroups: NavGroupShape[] = [
  {
    key: 'system',
    label: '系统',
    items: [
      { key: 'dashboard', label: '治理看板', icon: 'chart', to: '/' },
      { key: 'org', label: '组织与成员', icon: 'user', to: '/org' },
      { key: 'safety', label: '内容安全', icon: 'shield', to: '/safety' },
      { key: 'audit', label: '审计与合规', icon: 'clock', to: '/audit' },
      { key: 'usage', label: '成本与用量', icon: 'history', to: '/usage' },
    ],
  },
];

bindUnauthorized();
onMounted(() => {
  initAvatar();
  void loadSession();
  void syncWallpaper();
});
/** 壁纸是账号偏好：与学生端/教师端同源，换端登录保持一致 */
async function syncWallpaper(): Promise<void> {
  try {
    const { prefs } = await fetchPrefs();
    const wall = prefs.appearance?.wallpaper;
    applyWallpaper({ css: wallpaperCss(wall), dim: wall?.dim ?? 0 });
  } catch { /* 未登录或后端未起时保持默认底色 */ }
}

async function onSwitchAccount(): Promise<void> {
  await signOut();
  void router.replace('/');
}
function openSettings(): void {
  // 管理端没有独立设置页：偏好与安全入口统一落到组织与成员页
  void router.push('/org');
}

const currentUser = computed(() => ({
  avatarUrl: avatarUrl.value,
  ...userLabel(session.value),
  account: session.value?.account ?? '',
  role: session.value ? roleLabel(session.value.role) : '',
  org: session.value?.orgName ?? '',
}));
</script>

<style scoped>
.boot { display: grid; place-items: center; min-height: 100vh; color: var(--color-text-tertiary); font-size: var(--font-size-sm); }
</style>
