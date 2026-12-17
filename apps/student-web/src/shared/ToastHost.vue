<!-- 右下角提醒宿主：失败报告与后台结果统一在这里弹出，不遮挡对话主区域 -->
<template>
  <div v-if="toasts.items.length" class="toasts" role="status" aria-live="polite">
    <div v-for="item in toasts.items" :key="item.id" class="toast" :class="'toast--' + item.tone">
      <div class="toast__body">
        <strong class="toast__title">{{ item.title }}</strong>
        <p v-if="item.detail" class="toast__detail">{{ item.detail }}</p>
      </div>
      <button type="button" class="toast__x" title="关闭提醒" @click="dismissToast(item.id)">×</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { dismissToast, toasts } from '../shared/toast.ts';
</script>

<style scoped>
.toasts {
  position: fixed; right: 16px; bottom: 16px; z-index: var(--z-toast, 500);
  display: grid; gap: 8px; width: min(360px, calc(100vw - 32px));
  pointer-events: none;
}
.toast {
  display: flex; align-items: flex-start; gap: 8px; padding: 10px 12px;
  border: 1px solid var(--color-border); border-left: 3px solid var(--color-primary);
  border-radius: var(--radius-sm); background: var(--color-bg-elevated);
  box-shadow: var(--shadow-pop); pointer-events: auto;
}
.toast--error { border-left-color: var(--color-danger); }
.toast--warn { border-left-color: var(--color-warning); }
.toast--success { border-left-color: var(--color-success); }
.toast__body { flex: 1 1 auto; min-width: 0; display: grid; gap: 2px; }
.toast__title { font-size: var(--font-size-xs); color: var(--color-text-primary); font-weight: var(--font-weight-medium); }
.toast__detail { margin: 0; font-size: 11px; line-height: 1.55; color: var(--color-text-tertiary); word-break: break-word; }
.toast__x { flex: none; padding: 0 4px; font-size: 16px; line-height: 1; color: var(--color-text-tertiary); background: transparent; border: 0; cursor: pointer; }
.toast__x:hover { color: var(--color-text-primary); }
</style>