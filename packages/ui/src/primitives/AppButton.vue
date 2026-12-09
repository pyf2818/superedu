<template>
  <button class="btn" :class="['btn--' + variant, 'btn--' + size]" type="button" :disabled="disabled">
    <AppIcon v-if="icon" :name="icon" :size="size === 'sm' ? 14 : 16" />
    <span v-if="$slots.default" class="btn__label"><slot /></span>
  </button>
</template>

<script setup lang="ts">
import AppIcon from './AppIcon.vue';
import type { IconName } from '../icons/icon-paths.ts';

withDefaults(defineProps<{ variant?: 'primary' | 'soft' | 'ghost' | 'outline'; size?: 'sm' | 'md'; icon?: IconName; disabled?: boolean }>(), {
  variant: 'ghost',
  size: 'md',
  disabled: false,
});
</script>

<style scoped>
.btn {
  display: inline-flex; align-items: center; gap: var(--space-2);
  height: var(--button-height-md); padding: 0 var(--space-3);
  border: 1px solid transparent; border-radius: var(--button-radius);
  background: transparent; color: var(--color-text-secondary);
  font-size: var(--font-size-base); cursor: pointer;
  transition: background var(--duration-fast) ease, color var(--duration-fast) ease;
  white-space: nowrap;
}
.btn--sm { height: var(--button-height-sm); font-size: var(--font-size-sm); }
.btn:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
.btn--primary { background: var(--color-primary); color: var(--color-on-primary); }
.btn--primary:hover { background: var(--color-primary-hover); color: var(--color-on-primary); }
.btn--soft { background: var(--color-primary-soft); color: var(--color-primary); }
.btn--outline { border-color: var(--color-border-strong); color: var(--color-text-primary); }
.btn:disabled { opacity: .5; cursor: not-allowed; }
</style>
