<!--
  左下角用户卡：整卡可点，向上弹出用户模块（身份、账号、模型状态、退出与切换账号）。
  折叠态只留头像，点击同样能打开面板；右侧齿轮仍在，设置与账号互不挡住。
-->
<template>
  <button
    type="button"
    class="user"
    :class="{ 'user--collapsed': collapsed, 'user--open': open }"
    :title="collapsed ? user.name + ' · 点击查看账号' : '账号与身份：' + user.name"
    :aria-expanded="open"
    @click="emit('open')"
  >
    <span class="user__avatar" :style="user.avatarUrl ? undefined : { background: toneOf(user.name) }">
      <img v-if="user.avatarUrl" :src="user.avatarUrl" alt="" />
      <em v-else class="user__initial">{{ initialOf(user.name) }}</em>
      <em v-if="user.unread" class="user__dot">{{ user.unread }}</em>
    </span>
    <span v-if="!collapsed" class="user__meta">
      <strong>{{ user.name }}</strong>
      <span>{{ user.subLabel }}</span>
    </span>
    <AppIcon v-if="!collapsed" class="user__caret" name="chevronDown" :size="13" />
  </button>
</template>

<script setup lang="ts">
import AppIcon from '../primitives/AppIcon.vue';
import type { SidebarUserShape } from './nav-types.ts';
import { initialOf, toneOf } from './user-avatar.ts';

withDefaults(defineProps<{ user: SidebarUserShape; collapsed?: boolean; open?: boolean }>(), { collapsed: false, open: false });
const emit = defineEmits<{ open: [] }>();
</script>

<style scoped>
.user {
  display: flex; align-items: center; gap: var(--space-3); width: 100%;
  padding: var(--space-2) var(--space-3);
  border: 0; background: transparent; color: inherit; font: inherit;
  text-align: left; cursor: pointer; border-radius: var(--radius-md);
  transition: background var(--motion-fast, .15s) ease;
}
.user:hover { background: var(--color-surface-hover); }
.user:focus-visible { outline: 2px solid var(--color-primary); outline-offset: -2px; }
.user--open { background: var(--color-surface-hover); }
.user--collapsed { justify-content: center; padding: var(--space-2) 0; }
.user__avatar {
  position: relative; display: grid; place-items: center;
  width: var(--avatar-size); height: var(--avatar-size); flex: none;
  border-radius: var(--radius-full);
  background: linear-gradient(140deg, var(--color-primary), var(--color-primary-hover, var(--color-primary)));
  color: #fff; overflow: hidden; box-shadow: inset 0 -6px 12px rgba(0, 0, 0, .2);
}
.user__avatar img { width: 100%; height: 100%; object-fit: cover; }
.user__dot {
  position: absolute; top: -4px; right: -4px; min-width: 16px; height: 16px; padding: 0 4px;
  border-radius: var(--radius-full); background: var(--color-danger); color: #fff;
  font-size: 10px; font-style: normal; line-height: 16px; text-align: center;
}
.user__meta { display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto; }
.user__meta strong { font-size: var(--font-size-base); font-weight: var(--font-weight-medium); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.user__meta span { font-size: var(--font-size-xs); color: var(--color-text-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.user__caret { flex: none; color: var(--color-text-tertiary); }
/* 默认头像：姓名首字 + 渐变底，比通用小人图标更能区分是谁 */
.user__initial { font-style: normal; font-size: 13px; font-weight: var(--font-weight-semibold); color: #fff; line-height: 1; }
</style>