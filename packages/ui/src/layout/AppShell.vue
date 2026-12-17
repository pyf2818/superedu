<template>
  <div class="shell" :class="{ 'shell--collapsed': collapsed }" :style="shellStyle">
    <ParticleBackdrop />
    <AppTopBar :brand="brand" @toggle-sidebar="toggle">
      <template #actions><slot name="topbar-actions" /></template>
    </AppTopBar>
    <AppSidebar
      :groups="navGroups"
      :user="user"
      :collapsed="collapsed"
      :partners-when-collapsed="partnersWhenCollapsed"
      :settings-to="settingsTo"
      @logout="emit('logout')"
      @switch-account="emit('switch-account')"
      @open-settings="(section: string) => emit('open-settings', section)"
    >
      <template v-if="$slots['sidebar-partners']" #partners><slot name="sidebar-partners" /></template>
      <template v-if="$slots['sidebar-workspace']" #workspace><slot name="sidebar-workspace" /></template>
      <template v-if="$slots['sidebar-sessions']" #sessions><slot name="sidebar-sessions" /></template>
    </AppSidebar>
    <!-- 侧栏宽度把手：折叠态没有宽度可调，直接不渲染 -->
    <PaneResizeHandle
      v-if="!collapsed"
      v-model:width="sideWidth"
      class="shell__handle"
      storage-key="superedu:sidebar-width"
      :min="200"
      :max="420"
      :initial="232"
      edge="right"
      placement="manual"
      label="调整导航侧栏宽度"
    />
    <main class="shell__main"><slot /></main>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import AppTopBar from './AppTopBar.vue';
import AppSidebar from './AppSidebar.vue';
import ParticleBackdrop from './ParticleBackdrop.vue';
import PaneResizeHandle from './PaneResizeHandle.vue';
import { usePaneResize } from './usePaneResize.ts';
import type { NavGroupShape, SidebarUserShape } from './nav-types.ts';

const props = withDefaults(defineProps<{
  brand: { mark: string; name: string; badge?: string };
  navGroups: NavGroupShape[];
  user: SidebarUserShape;
  storageKey?: string;
  /** 折叠时仍显示伙伴头像图标（教师端三个 Agent 的唯一切换入口） */
  partnersWhenCollapsed?: boolean;
  /** 设置页地址：给了就在侧栏底部用户卡右侧显示齿轮 */
  settingsTo?: string;
}>(), { storageKey: 'superedu-sidebar', partnersWhenCollapsed: false, settingsTo: '' });

/** 账号动作由宿主 App 处理：登录态与跳转都在那里，Shell 只转发 */
const emit = defineEmits<{
  logout: [];
  'switch-account': [];
  'open-settings': [section: string];
}>();

const collapsed = ref(readCollapsed());

/** 侧栏宽度：拖过就记住；折叠时使用设计令牌里的窄栏宽度 */
const { width: sideWidth } = usePaneResize({
  storageKey: 'superedu:sidebar-width',
  min: 200,
  max: 420,
  initial: 232,
  edge: 'right',
});
const shellStyle = computed(() => (collapsed.value ? {} : { '--layout-sidebar': sideWidth.value + 'px' }));

function readCollapsed(): boolean {
  if (window.innerWidth < 1000) return true;
  try { return localStorage.getItem(props.storageKey) === '1'; } catch { return false; }
}
function toggle(): void {
  collapsed.value = !collapsed.value;
  try { localStorage.setItem(props.storageKey, collapsed.value ? '1' : '0'); } catch { /* noop */ }
}
</script>

<style scoped>
.shell {
  display: grid; height: 100vh; min-height: 0;
  grid-template-columns: var(--layout-sidebar) minmax(0, 1fr);
  grid-template-rows: var(--layout-topbar) minmax(0, 1fr);
  grid-template-areas: "top top" "side main";
  /* 底色交给 body，留出粒子层：壁纸遮罩 → 壁纸 → 环境光，粒子 canvas 压在最上面一层背景之上 */
  background-color: transparent;
  background-image: var(--app-wallpaper-veil, transparent), var(--app-wallpaper, none), var(--color-ambient-glow);
  background-size: cover, cover, auto;
  background-position: center, center, center;
  background-repeat: no-repeat, no-repeat, no-repeat;

}
.shell--collapsed { grid-template-columns: var(--layout-sidebar-collapsed) minmax(0, 1fr); }
/* 把手的落点：贴在侧栏与主区之间那条缝上 */
.shell { position: relative; }
.shell > :not(.particle-backdrop):not(.shell__handle) { position: relative; z-index: 1; }
.shell__handle { position: absolute; left: calc(var(--layout-sidebar) - 4px); top: 0; bottom: 0; }
/* overflow-x hidden：主区内容宽度超出列宽时裁掉，不许横向溢出盖到侧栏或把布局撑破 */
.shell__main { grid-area: main; min-width: 0; min-height: 0; overflow-y: auto; overflow-x: hidden; }
</style>
