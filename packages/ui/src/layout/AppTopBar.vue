<template>
  <header class="top">
    <div class="top__brand">
      <button class="top__mark" type="button" :title="brand.name" @click="$emit('toggle-sidebar')">
        <span>{{ brand.mark }}</span>
      </button>
      <strong class="top__name">{{ brand.name }}</strong>
      <AppTag v-if="brand.badge" tone="primary">{{ brand.badge }}</AppTag>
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
import AppTag from '../primitives/AppTag.vue';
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
  background: var(--color-glass-surface);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border-bottom: 1px solid var(--color-border);
  z-index: 20;
}
.top__brand { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
.top__mark {
  display: grid; place-items: center; width: 26px; height: 26px; padding: 0; flex: none;
  border: 0; border-radius: var(--radius-sm); background: var(--color-primary);
  color: var(--color-on-primary); font-size: var(--font-size-xs); cursor: pointer;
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
