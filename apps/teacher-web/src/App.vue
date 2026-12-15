<template>
  <div v-if="!authReady" class="boot">正在校验会话…</div>
  <LoginView v-else-if="!session" />
  <RouterView v-else-if="standalone" />
  <AppShell v-else :brand="brand" :nav-groups="navGroups" :user="currentUser">
    <template #topbar-actions>
      <AppTag v-if="trialBadge" tone="warning">{{ trialBadge }}</AppTag>
      <AppIconButton name="search" label="全局搜索 (Ctrl+Shift+K)" @click="searchOpen = true" />
      <AppIconButton name="bell" label="通知中心" @click="notifyOpen = !notifyOpen" />
      <AppButton variant="outline" size="sm" icon="monitor" @click="remoteOpen = true">遥控器</AppButton>
      <AppButton variant="outline" size="sm" icon="nib" @click="openModelSettings">{{ modelBadge }}</AppButton>
      <AppButton variant="ghost" size="sm" @click="signOut">退出</AppButton>
    </template>
    <template #sidebar-partners>
      <PartnerList :partners="partners" />
    </template>
    <template #sidebar-sessions>
      <SessionList :items="recentSessions" />
    </template>
    <ModelBanner settings-path="/settings" />
    <RouterView />
    <RemoteControlDrawer :open="remoteOpen" @close="remoteOpen = false" />
    <QuickSearchModal :open="searchOpen" :entries="searchEntries" @close="searchOpen = false" />
    <NotificationPopover :open="notifyOpen" :items="notices" @close="notifyOpen = false" />
  </AppShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterView, useRoute, useRouter } from 'vue-router';
import {
  AppButton, AppIconButton, AppShell, AppTag, ModelBanner,
  NotificationPopover, PartnerList, QuickSearchModal,
  type NoticeEntry, type PartnerItem, type SearchEntry,
} from '@superedu/ui';
import { fetchPrefs, sessionBadge, wallpaperCss } from '@superedu/sdk';
import { applyWallpaper } from '@superedu/ui';
import { brand, navGroups } from './app/navigation.ts';
import { recentSessions, refreshSessions } from './app/session.ts';
import { authReady, bindUnauthorized, loadSession, session, signOut, userLabel } from './app/auth.ts';
import { fetchHealth } from './app/api-client.ts';
import LoginView from './app/LoginView.vue';
import SessionList from './features/home/components/SessionList.vue';
import RemoteControlDrawer from './features/channel/RemoteControlDrawer.vue';

const route = useRoute();
const router = useRouter();
const remoteOpen = ref(false);
const searchOpen = ref(false);
const notifyOpen = ref(false);
const modelReady = ref(true);
const modelLabel = ref('模型与算力');

const partners: PartnerItem[] = [
  { name: '教学 Agent', initial: '教', desc: '备课 · 3D 交互课件', to: '/teaching', tone: '#2f7a52', status: '就绪' },
  { name: '办公 Agent', initial: '办', desc: '公文 · 浏览器 · 桌面', to: '/office', tone: '#3b82f6' },
  { name: '竞赛 Agent', initial: '赛', desc: '世校赛 · 省赛时间线', to: '/competition', tone: '#e9703f' },
];

const searchEntries = computed<SearchEntry[]>(() => [
  { key: 'n1', kind: '工作台', title: '教学 Agent（备课与交互课件）', sub: '/teaching', to: '/teaching' },
  { key: 'n2', kind: '工作台', title: '办公 Agent（公文表格与自动化）', sub: '/office', to: '/office' },
  { key: 'n3', kind: '工作台', title: '竞赛 Agent（赛程时间线与采集）', sub: '/competition', to: '/competition' },
  { key: 'n4', kind: '空间', title: '教学空间 · 专业与课程 / 知识库 / 产物', sub: '/space', to: '/space' },
  { key: 'n5', kind: '广场', title: '用户广场 · 案例交互预览与求教', sub: '/plaza', to: '/plaza' },
  { key: 'n6', kind: '系统', title: '平台设置与模型配置', sub: '/settings', to: '/settings' },
  ...recentSessions.value.map((s) => ({ key: 's-' + s.id, kind: s.platformLabel, title: s.title, sub: s.time, to: s.to })),
]);

const notices = computed<NoticeEntry[]>(() => {
  const list: NoticeEntry[] = [];
  if (!modelReady.value) {
    list.push({ id: 'm', tag: '待配置', tone: 'warn', title: '尚未配置可用大模型', detail: '点击前往设置页配置模型接口地址与密钥', to: '/settings' });
  }
  for (const s of recentSessions.value.slice(0, 3)) {
    list.push({ id: s.id, tag: s.platformLabel, tone: 'info', title: s.title, detail: s.time ? '最近任务 · ' + s.time : '最近任务', to: s.to });
  }
  return list;
});

function onKeyDown(ev: KeyboardEvent): void {
  if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && ev.key.toLowerCase() === 'k') {
    ev.preventDefault();
    searchOpen.value = !searchOpen.value;
  }
}

async function syncTopState(): Promise<void> {
  try {
    const h = await fetchHealth();
    modelReady.value = Boolean(h.modelState?.ready ?? true);
    modelLabel.value = h.modelState?.ready ? (h.modelState.label || '模型已就绪').replace(/（.*$/, '') : '配置模型';
  } catch { /* noop */ }
  await refreshSessions();
  await syncWallpaper();
}

/** 壁纸是账号偏好：换设备登录也要一样，所以取服务端那份，不存本机 */
async function syncWallpaper(): Promise<void> {
  try {
    const { prefs } = await fetchPrefs();
    const wall = prefs.appearance?.wallpaper;
    applyWallpaper({ css: wallpaperCss(wall), dim: wall?.dim ?? 0 });
  } catch { /* 未登录或后端未起时保持默认底色 */ }
}

bindUnauthorized();
onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  void loadSession();
  void syncTopState();
});
onBeforeUnmount(() => { window.removeEventListener('keydown', onKeyDown); });

const standalone = computed(() => route.name === 'settings');
const currentUser = computed(() => ({ ...userLabel(session.value), unread: notices.value.length }));
const trialBadge = computed(() => sessionBadge(session.value));
const modelBadge = computed(() => modelLabel.value);
function openModelSettings(): void { void router.push('/settings'); }
</script>

<style scoped>
.boot { display: grid; place-items: center; min-height: 100vh; color: var(--color-text-tertiary); font-size: var(--font-size-sm); }
</style>