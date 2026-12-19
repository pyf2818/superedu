<!--
  预览壳头部：统一「类型徽章 / 文件名 / 体积 / 更新时间 + 操作按钮」的一行。
  深浅色都走设计令牌；窄屏自然换行，不溢出、不重叠。
-->
<template>
  <header class="ph">
    <span class="ph__badge" :class="'ph__badge--' + tone">{{ badgeText }}</span>
    <div class="ph__names">
      <p class="ph__title" :title="title">{{ title }}</p>
      <p v-if="metaText" class="ph__meta">{{ metaText }}</p>
    </div>
    <div class="ph__acts">
      <slot name="actions" />
      <slot name="default" />
      <button
        v-if="closable"
        type="button"
        class="ph__btn ph__btn--close"
        title="关闭（Esc）"
        aria-label="关闭预览"
        @click="emit('close')"
      ><AppIcon name="close" :size="14" /></button>
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '../primitives/AppIcon.vue';
import { extOf, formatBytes, formatStamp } from './preview-meta.ts';

const props = withDefaults(defineProps<{
  title: string;
  /** 文件名（用于推断类型徽章）；也可用 badge 直接指定 */
  fileName?: string;
  badge?: string;
  size?: number;
  updatedAt?: number;
  /** 徽章色：neutral 常规 / primary 网页 / success 就绪 / warning 二进制 */
  tone?: 'neutral' | 'primary' | 'success' | 'warning';
  closable?: boolean;
}>(), { tone: 'neutral', fileName: '', badge: '', size: 0, updatedAt: 0, closable: false });

const emit = defineEmits<{ close: [] }>();

const badgeText = computed(() => props.badge || extOf(props.fileName || props.title) || '文件');
const metaText = computed(() => {
  const parts: string[] = [];
  if (props.size) parts.push(formatBytes(props.size));
  const stamp = formatStamp(props.updatedAt);
  if (stamp) parts.push('更新于 ' + stamp);
  return parts.join(' · ');
});
</script>

<style scoped>
.ph {
  display: flex; align-items: center; gap: 10px; min-width: 0;
  padding: 8px 12px; background: var(--color-bg-elevated);
  border-bottom: 1px solid var(--color-border);
}
.ph__badge {
  flex: none; min-width: 38px; height: 26px; padding: 0 7px; display: inline-grid; place-items: center;
  border-radius: var(--radius-sm); border: 1px solid var(--color-border);
  background: var(--color-tint); color: var(--color-text-secondary);
  font-family: var(--font-family-mono); font-size: 10px; letter-spacing: .04em;
}
.ph__badge--primary { color: var(--color-primary); border-color: color-mix(in srgb, var(--color-primary) 32%, var(--color-border)); background: var(--color-primary-soft); }
.ph__badge--success { color: var(--color-success); border-color: color-mix(in srgb, var(--color-success) 32%, var(--color-border)); }
.ph__badge--warning { color: var(--color-warning); border-color: color-mix(in srgb, var(--color-warning) 32%, var(--color-border)); }
.ph__names { flex: 1 1 120px; min-width: 0; display: grid; gap: 1px; }
.ph__title {
  margin: 0; font-size: var(--font-size-sm); font-weight: var(--font-weight-medium);
  color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ph__meta {
  margin: 0; font-size: 11px; color: var(--color-text-tertiary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ph__acts { flex: none; display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 4px; max-width: 100%; }
.ph__btn {
  display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 8px;
  border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  background: transparent; color: var(--color-text-secondary); font-size: 11px;
  cursor: pointer; white-space: nowrap; text-decoration: none;
  transition: border-color var(--duration-fast) ease, color var(--duration-fast) ease, background var(--duration-fast) ease;
}
.ph__btn:hover { border-color: var(--color-primary); color: var(--color-primary); background: var(--color-surface-hover); }
.ph__btn--close { padding: 0 6px; }
@media (max-width: 560px) {
  .ph { flex-wrap: wrap; }
  .ph__acts { width: 100%; justify-content: flex-start; }
}
</style>
