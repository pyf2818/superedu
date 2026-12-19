<template>
  <div v-if="!authReady" class="boot">正在校验会话…</div>
  <LoginView v-else-if="!session" />
  <!-- 设置是独立整页：不套工作台外壳（不留侧栏与顶栏），占满整个窗口，✕ 直接回工作台 -->
  <RouterView v-else-if="isSettingsPage" />
  <AppShell v-else :brand="brand" :nav-groups="navGroups" :user="currentUser" partners-when-collapsed settings-to="/settings"
    @logout="onLogout" @switch-account="onSwitchAccount" @open-settings="openSettingsSection">
    <template #topbar-actions>
      <AppButton class="topbar-new" variant="soft" size="sm" icon="nib" @click="openNewTask">{{ isAgentPage ? '新对话' : isKbPage ? '新建文件' : '新建' }}</AppButton>
      <AppTag v-if="trialBadge" tone="warning">{{ trialBadge }}</AppTag>
      <AppIconButton name="search" label="全局搜索 (Ctrl+Shift+K)" @click="searchOpen = true" />
      <AppIconButton name="bell" label="通知中心" @click="notifyOpen = !notifyOpen" />
      <AppButton variant="outline" size="sm" icon="nib" @click="openModelSettings">{{ modelBadge }}</AppButton>
    </template>
    <template #sidebar-partners>
      <PartnerList :partners="partners" allow-workspace />
    </template>
    <template #sidebar-workspace>
      <SidebarWorkspace />
    </template>
    <ModelBanner settings-path="/settings?section=providers" />
    <RouterView />
    <ToastHost />
    <AgentMindDrawer />
    <SkillBuilder v-if="builder" :agent-id="builder.agentId" :mode="builder.mode" @close="closeBuilder()" @saved="onSkillSaved" />
    <QuickSearchModal :open="searchOpen" :entries="searchEntries" @close="searchOpen = false" />
    <NotificationPopover :open="notifyOpen" :items="notices" @close="notifyOpen = false" />
  </AppShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterView, useRoute, useRouter } from 'vue-router';
import {
  AppButton, AppIconButton, AppShell, AppTag, ModelBanner,
  NotificationPopover, PartnerList, QuickSearchModal, SidebarWorkspace, requestNewChat,
  type NoticeEntry, type PartnerItem, type SearchEntry,
} from '@superedu/ui';
import { fetchPrefs, roleLabel, sessionBadge, wallpaperCss } from '@superedu/sdk';
import ToastHost from './shared/ToastHost.vue';
import { pushToast } from './shared/toast.ts';
import { AgentMindDrawer, SkillBuilder, applyWallpaper, avatarUrl, builder, closeBuilder, initAvatar } from '@superedu/ui';
import { brand, navGroups } from './app/navigation.ts';
import { recentSessions, refreshSessions } from './app/session.ts';
import { authReady, bindUnauthorized, loadSession, session, signOut, userLabel } from './app/auth.ts';
import { fetchHealth } from './app/api-client.ts';
import LoginView from './app/LoginView.vue';


const router = useRouter();
const route = useRoute();
/** 设置页独占整屏：路由名一变成 settings 就不再渲染工作台外壳 */
const isSettingsPage = computed(() => route.name === 'settings');
const searchOpen = ref(false);
const notifyOpen = ref(false);
const modelReady = ref(true);
const modelLabel = ref('模型与算力');

const partners: PartnerItem[] = [
  { name: '教学 Agent', icon: 'book', desc: '备课 · 3D 交互课件', to: '/teaching', tone: '#2f7a52', tone2: '#5fb37f' },
  { name: '办公 Agent', icon: 'clipboard', desc: '公文 · 浏览器 · 桌面', to: '/office', tone: '#2563eb', tone2: '#60a5fa' },
  { name: '竞赛 Agent', icon: 'trophy', desc: '世校赛 · 省赛时间线', to: '/competition', tone: '#e9703f', tone2: '#f6a26a' },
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
  initAvatar();
  window.addEventListener('keydown', onKeyDown);
  void loadSession();
  void syncTopState();
});
onBeforeUnmount(() => { window.removeEventListener('keydown', onKeyDown); });

const currentUser = computed(() => ({
  avatarUrl: avatarUrl.value,
  ...userLabel(session.value),
  unread: notices.value.length,
  // 用户模块要如实说明「现在是谁在操作」：账号与身份取会话里的真值
  account: session.value?.account ?? '',
  role: session.value ? roleLabel(session.value.role) : '',
  org: session.value?.orgName ?? '',
}));
const trialBadge = computed(() => sessionBadge(session.value));
const modelBadge = computed(() => modelLabel.value);
function openModelSettings(): void { openSettingsSection('providers'); }

/** 设置分区直达：?section= 由设置页读取，避免进来还要再找一遍模型配置 */
function openSettingsSection(section: string): void {
  void router.push({ path: '/settings', query: { section } });
}

async function onLogout(): Promise<void> {
  await signOut();
}

/** 切换账号＝先干净退出，再回到登录页用另一个账号进来（不残留上一个身份的会话） */
async function onSwitchAccount(): Promise<void> {
  await signOut();
  void router.replace('/');
}
/** 对话构建的技能/工作流存好之后，右下角确认一下，并提示怎么调用 */
function onSkillSaved(name: string): void {
  pushToast({ tone: 'success', title: '已保存：' + name, detail: '在输入框里输入 / 就能从列表里选到它' });
}
/** 顶栏是唯一的「新建对话」入口：在某个 Agent 页就清空当前对话，知识库页直接新建文件，其它页回首页多 Agent 舞台 */
const AGENT_ROUTES = new Set(['teaching', 'office', 'competition']);
const isAgentPage = computed(() => AGENT_ROUTES.has(String(route.name)));
const isKbPage = computed(() => route.name === 'kb');
function openNewTask(): void {
  if (isAgentPage.value) { requestNewChat(); return; }
  if (isKbPage.value) { window.dispatchEvent(new Event('superedu:kb-new')); return; }
  void router.push('/');
}
</script>

<style scoped>
.boot { display: grid; place-items: center; min-height: 100vh; color: var(--color-text-tertiary); font-size: var(--font-size-sm); }
/* 窗口窄时顶栏放不下文字，只留图标，避免把主题切换挤掉 */
@media (max-width: 900px) { .topbar-new :deep(.btn__label) { display: none; } }
</style>