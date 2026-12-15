<template>
  <div v-if="!authReady" class="boot">正在校验会话…</div>
  <LoginView v-else-if="!session" />
  <!-- 设置是独立窗口页：不套工作台外壳，只由设置窗口自己的标题栏承担导航 -->
  <RouterView v-else-if="standalone" />
  <AppShell v-else :brand="brand" :nav-groups="navGroups" :user="currentUser">
    <template #topbar-actions>
      <AppTag v-if="trialBadge" tone="warning">{{ trialBadge }}</AppTag>
      <AppIconButton name="search" label="全局搜索 (Ctrl+Shift+K)" @click="searchOpen = true" />
      <AppIconButton name="bell" label="通知中心" @click="notifyOpen = !notifyOpen" />
      <AppButton variant="ghost" size="sm" @click="signOut">退出</AppButton>
    </template>
    <template #sidebar-partners>
      <PartnerList :partners="partners" />
    </template>
    <ModelBanner settings-path="/settings" />
    <RouterView />
    <QuickSearchModal :open="searchOpen" :entries="searchEntries" @close="searchOpen = false" />
    <NotificationPopover :open="notifyOpen" :items="notices" title="学习提醒" @close="notifyOpen = false" />
  </AppShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterView, useRoute } from 'vue-router';
import {
  AppButton, AppIconButton, AppShell, AppTag, ModelBanner,
  NotificationPopover, PartnerList, QuickSearchModal,
  type NoticeEntry, type PartnerItem, type SearchEntry,
} from '@superedu/ui';
import { api, fetchPrefs, sessionBadge, wallpaperCss } from '@superedu/sdk';
import { applyWallpaper } from '@superedu/ui';
import { brand, navGroups } from './app/navigation.ts';
import { authReady, bindUnauthorized, loadSession, session, signOut, userLabel } from './app/auth.ts';
import LoginView from './app/LoginView.vue';

interface TimelineNodeLike { id: string; title: string; category: string; date: string | null; dateText: string }

const route = useRoute();
const searchOpen = ref(false);
const notifyOpen = ref(false);
const modelReady = ref(true);
const upcoming = ref<TimelineNodeLike[]>([]);

/** 伙伴状态只说真话：模型没配好就是「待配模型」，不写死「就绪」 */
const partners = computed<PartnerItem[]>(() => [
  { name: '助学导师', initial: '学', desc: '答疑 · 动画 · 资料 · 自测', to: '/', tone: '#2f7a52', status: modelReady.value ? '就绪' : '待配模型' },
  { name: '赛事助手', initial: '赛', desc: '赛程 · 规程 · 备赛', to: '/competition', tone: '#e9703f' },
]);

const searchEntries: SearchEntry[] = [
  { key: 'n1', kind: '学习', title: '助学 Studio（答疑 · 动画 · 资料 · 自测）', sub: '/', to: '/' },
  { key: 'n2', kind: '课堂', title: '我的课堂 · 教师公开课程与资料', sub: '/classroom', to: '/classroom' },
  { key: 'n3', kind: '资料', title: '我的资料 · 上传讲义与笔记', sub: '/materials', to: '/materials' },
  { key: 'n4', kind: '练习', title: '练习与错题本', sub: '/practice', to: '/practice' },
  { key: 'n5', kind: '报告', title: '学习报告与知识点分布', sub: '/report', to: '/report' },
  { key: 'n6', kind: '赛事', title: '比赛信息 · 赛程与规程', sub: '/competition', to: '/competition' },
  { key: 'n7', kind: '广场', title: '用户广场', sub: '/plaza', to: '/plaza' },
  { key: 'n8', kind: '系统', title: '设置', sub: '/settings', to: '/settings' },
];

/** 通知只放真实数据：没配模型、以及确实带日期的未来赛程节点；没有就留空，不编提醒 */
const notices = computed<NoticeEntry[]>(() => {
  const list: NoticeEntry[] = [];
  if (!modelReady.value) {
    list.push({ id: 'model', tag: '待配置', tone: 'warn', title: '尚未配置可用大模型', detail: '点击前往设置页配置模型接口地址与密钥', to: '/settings' });
  }
  for (const node of upcoming.value) {
    list.push({ id: node.id, tag: node.category, tone: 'info', title: node.title, detail: '赛程节点 · ' + (node.date ?? node.dateText), to: '/competition' });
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
    const health = await api.get<{ modelState?: { ready: boolean } }>('/health');
    modelReady.value = Boolean(health.modelState?.ready ?? true);
  } catch { /* 后端没起时不要把顶栏染红 */ }
  try {
    const data = await api.get<{ nodes: TimelineNodeLike[] }>('/competition/timeline');
    const today = new Date().toISOString().slice(0, 10);
    upcoming.value = data.nodes
      .filter((node) => node.date && node.date >= today)
      .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
      .slice(0, 3);
  } catch { /* 没有赛事数据就不显示提醒 */ }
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

// 先绑定 401 回登录页，再拉会话：顺序反了会让首个 401 丢失
bindUnauthorized();
onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  void loadSession();
  void syncTopState();
});
onBeforeUnmount(() => { window.removeEventListener('keydown', onKeyDown); });

/** 只有设置页走独立窗口：其它页面仍是工作台内的一页 */
const standalone = computed(() => route.name === 'settings');

const currentUser = computed(() => ({ ...userLabel(session.value), unread: notices.value.length }));
// 游客/只读账号：把「数据不入库」放在顶栏，别让用户在退出后才发现产物没了
const trialBadge = computed(() => sessionBadge(session.value));
</script>

<style scoped>
.boot { display: grid; place-items: center; min-height: 100vh; color: var(--color-text-tertiary); font-size: var(--font-size-sm); }
</style>
