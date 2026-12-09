<template>
  <span class="tag" :class="'tag--' + tone"><slot /></span>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ tone?: 'neutral' | 'primary' | 'success' | 'warning' | 'danger' }>(), { tone: 'neutral' });
</script>

<style scoped>
.tag {
  display: inline-flex; align-items: center; height: 22px; padding: 0 var(--space-2);
  border-radius: var(--radius-xs); font-size: var(--font-size-xs); line-height: 1; white-space: nowrap;
  background: var(--color-code-bg); color: var(--color-text-secondary);
}
.tag--primary { background: var(--color-primary-soft); color: var(--color-primary); }
.tag--success { color: var(--color-success); }
.tag--warning { color: var(--color-warning); }
.tag--danger { color: var(--color-danger); }
</style>
