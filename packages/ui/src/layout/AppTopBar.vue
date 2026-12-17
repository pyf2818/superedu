<template>
  <header class="top">
    <div class="top__brand">
      <button class="top__mark" type="button" :title="brand.name" @click="$emit('toggle-sidebar')">
        <AppIcon name="book" :size="17" />
      </button>
      <strong class="top__name">{{ brand.name }}</strong>
      <span v-if="brand.badge" class="top__badge">{{ brand.badge }}</span>
    </div>
    <div class="top__actions">
      <slot name="actions" />
      <div class="theme" role="group" aria-label="主题切换">
        <button
          v-for="m in themeModes"
          :key="m"
          class="theme__btn"
          :data-active="mode === m"
          type="button"
          :title="themeLabel(m)"
          @click="setMode(m)"
        >
          <AppIcon :name="themeIcon(m)" :size="15" />
        </button>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
import AppIcon from '../primitives/AppIcon.vue';
import { useTheme, themeModes, type ThemeMode } from '../theme/useTheme.ts';
import type { IconName } from '../icons/icon-paths.ts';

withDefaults(defineProps<{ brand: { mark: string; name: string; badge?: string } }>(), {});
defineEmits<{ 'toggle-sidebar': [] }>();

const { mode, setMode } = useTheme();

const ICONS: Record<ThemeMode, IconName> = { light: 'sun', dark: 'moon', system: 'monitor' };
const LABELS: Record<ThemeMode, string> = { light: '浅色', dark: '深色', system: '跟随系统' };
function themeIcon(m: ThemeMode): IconName { return ICONS[m]; }
function themeLabel(m: ThemeMode): string { return LABELS[m]; }
</script>

<style scoped>
.top {
  grid-area: top; display: flex; align-items: center; justify-content: space-between;
  gap: var(--space-4); padding: 0 var(--space-4);
  background: color-mix(in srgb, var(--color-glass-surface) 62%, transparent);
  /* 不用 backdrop-filter：本环境下它采样不到下层 canvas，会把粒子糊成一块纯色 */
  border-bottom: 1px solid var(--color-border);
  z-index: 20;
}
.top__brand { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
/* 品牌标识用透明描边 SVG：不做彩色方块，避免和内容抢注意力 */
.top__mark {
  display: grid; place-items: center; width: 26px; height: 26px; padding: 0; flex: none;
  border: 0; border-radius: var(--radius-sm); background: transparent;
  color: var(--color-text-primary); cursor: pointer;
}
.top__mark:hover { background: var(--color-surface-hover); }
.top__badge {
  padding: 0 6px; border-radius: var(--radius-full); border: 1px solid var(--color-border-strong);
  font-size: 10px; line-height: 16px; color: var(--color-text-tertiary); white-space: nowrap;
}
/* 窗口窄时品牌名截断而不是折成三行：顶栏高度是固定的 48px，折行会顶穿 */
.top__name {
  font-size: var(--font-size-base); font-weight: var(--font-weight-semibold);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; flex: 0 1 auto;
}
/* 窗口窄到放不下品牌名时整块隐去，留个 logo 就够了；挤成省略号反而更难看 */
@media (max-width: 900px) { .top__name { display: none; } }
.top__actions { display: flex; align-items: center; gap: var(--space-2); flex: none; }
.theme { display: flex; gap: 2px; padding: 2px; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-full); }
.theme__btn {
  display: grid; place-items: center; width: 26px; height: 22px;
  border: 0; border-radius: var(--radius-full); background: transparent;
  color: var(--color-text-tertiary); cursor: pointer;
}
.theme__btn[data-active="true"] { background: var(--color-primary-soft); color: var(--color-primary); }
</style>
