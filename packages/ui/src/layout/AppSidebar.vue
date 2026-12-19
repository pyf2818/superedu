<!--
  侧栏外壳：导航（平铺，不折叠）→ 工作伙伴 → 工作空间 → 对话记录 → 底部用户卡与设置入口。
  折叠态下只保留图标与伙伴头像，空间/记录收进各自的图标入口，避免把 56px 宽挤爆。
-->
<template>
  <aside class="side" :class="{ 'side--collapsed': collapsed }">
    <div class="side__scroll">
      <!-- 工作伙伴在最上面：它是切 Agent 的主入口，比导航更像「当前在跟谁干活」 -->
      <div v-if="$slots.partners && (!collapsed || partnersWhenCollapsed)" class="side__partners">
        <slot name="partners" />
      </div>
      <nav class="side__nav"><AppNavList :groups="groups" :collapsed="collapsed" /></nav>
      <div v-if="$slots.workspace" class="side__section">
        <slot name="workspace" />
      </div>
      <div v-if="!collapsed && $slots.sessions" class="side__section">
        <slot name="sessions" />
      </div>
    </div>
    <div class="side__foot">
      <AppUserCard :user="user" :collapsed="collapsed" :open="panelOpen" @open="togglePanel" />
      <RouterLink v-if="settingsTo" class="side__gear" :to="settingsTo" :title="'设置'">
        <AppIcon name="settings" :size="15" />
      </RouterLink>
      <Teleport to="body">
        <UserPanel
          v-if="panelOpen"
        :user="user"
        :busy="busy"
        @close="panelOpen = false"
        @logout="onLogout"
        @switch-account="onSwitchAccount"
          @open-settings="onOpenSettings"
        />
      </Teleport>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, ref } from 'vue';
import { RouterLink } from 'vue-router';
import AppIcon from '../primitives/AppIcon.vue';
import AppNavList from './AppNavList.vue';
import AppUserCard from './AppUserCard.vue';
import { SIDEBAR_COLLAPSED_KEY, type NavGroupShape, type SidebarUserShape } from './nav-types.ts';
import UserPanel from './UserPanel.vue';

const props = withDefaults(defineProps<{
  groups: NavGroupShape[];
  user: SidebarUserShape;
  collapsed?: boolean;
  /** 折叠时是否仍显示伙伴区（教师端：三个 Agent 只有伙伴入口，折叠态只留头像图标） */
  partnersWhenCollapsed?: boolean;
  /** 设置页地址：给了就在用户卡右侧显示齿轮入口 */
  settingsTo?: string;
  /** 外部正在执行退出/切换，面板里按钮置灰，避免重复点 */
  busy?: boolean;
}>(), {
  collapsed: false,
  partnersWhenCollapsed: false,
  settingsTo: '',
  busy: false,
});

/** 用户模块事件向 App 层转发：账号动作必须由持有登录态的 App 决定，面板只负责发起 */
const emit = defineEmits<{
  logout: [];
  'switch-account': [];
  'open-settings': [section: string];
}>();

const panelOpen = ref(false);

function togglePanel(): void { panelOpen.value = !panelOpen.value; }
function onLogout(): void { panelOpen.value = false; emit('logout'); }
function onSwitchAccount(): void { panelOpen.value = false; emit('switch-account'); }
function onOpenSettings(section: string): void { panelOpen.value = false; emit('open-settings', section); }

/** 点面板外的任何地方、或按 Esc，都收回面板：不让人以为它是个页面。
 *  面板是 Teleport 到 body 的，判定必须把 .up 自己算作「内部」，否则 mousedown 捕获阶段就把它卸了，
 *  后面的 click 落空——表现就是面板里每一项都点不动。 */
function onDocPointer(ev: MouseEvent): void {
  if (!panelOpen.value) return;
  const target = ev.target as HTMLElement | null;
  if (target && target.closest('.side__foot, .up')) return;
  panelOpen.value = false;
}
function onDocKey(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') panelOpen.value = false;
}
onMounted(() => {
  document.addEventListener('mousedown', onDocPointer, true);
  document.addEventListener('keydown', onDocKey, true);
});
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocPointer, true);
  document.removeEventListener('keydown', onDocKey, true);
});

provide(SIDEBAR_COLLAPSED_KEY, computed(() => props.collapsed));
</script>

<style scoped>
.side {
  grid-area: side; display: flex; flex-direction: column; min-height: 0; min-width: 0; overflow: clip;
  /* 粒子层垫在侧栏下方：这里只做半透明遮罩，不加 backdrop-filter——
     它会把底下的 canvas 采样成纯色，粒子就全糊没了 */
  background: color-mix(in srgb, var(--color-sidebar) 34%, transparent);
  border-right: 1px solid var(--color-border);
}
.side__scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: var(--space-2) var(--space-2) var(--space-3); display: flex; flex-direction: column; gap: var(--space-3); }
.side__nav { flex: none; }
.side__partners { flex: none; padding-bottom: var(--space-1); }
.side__section { flex: none; border-top: 1px solid var(--color-border); padding-top: var(--space-2); }
.side__foot { position: relative; flex: none; display: flex; align-items: center; gap: 2px; padding-right: 6px; border-top: 1px solid var(--color-border); }
.side__foot > :first-child { flex: 1 1 auto; min-width: 0; }
.side--collapsed .side__foot { flex-direction: column; align-items: center; gap: 0; padding: 2px 0 6px; }
.side__gear {
  display: grid; place-items: center; width: 28px; height: 28px; flex: none; border-radius: var(--radius-sm);
  color: var(--color-text-tertiary);
}
.side__gear:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
.side__gear.router-link-active { background: var(--color-primary-soft); color: var(--color-primary); }
</style>