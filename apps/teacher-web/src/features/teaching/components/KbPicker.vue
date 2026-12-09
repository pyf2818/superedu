<template>
  <section class="picker">
    <header class="picker__head">
      <h3 class="picker__title">检索范围</h3>
      <span class="picker__hint">{{ selectedLabel }}</span>
    </header>
    <div class="picker__list">
      <label v-for="base in bases" :key="base.id" class="item">
        <input type="checkbox" :checked="modelValue.includes(base.id)" @change="toggle(base.id)" />
        <span class="item__name">{{ base.name }}</span>
        <AppTag :tone="base.visibility === 'private' ? 'warning' : 'neutral'">{{ base.visibility === 'private' ? '私有' : '公开' }}</AppTag>
      </label>
      <p v-if="!bases.length" class="picker__empty">知识库为空：请先在「知识库」页上传教材或课程标准。</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { AppTag } from '@superedu/ui';
import type { KbBase } from '../../../app/api-client.ts';

const props = defineProps<{ modelValue: string[]; bases: KbBase[] }>();
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>();

const selectedLabel = computed(() => props.modelValue.length ? '已选 ' + props.modelValue.length + ' 个库' : '默认使用全部可见库');

function toggle(id: string): void {
  const next = props.modelValue.includes(id) ? props.modelValue.filter((item) => item !== id) : [...props.modelValue, id];
  emit('update:modelValue', next);
}
</script>

<style scoped>
.picker { display: grid; gap: var(--space-2); }
.picker__head { display: flex; align-items: baseline; justify-content: space-between; }
.picker__title { font-size: var(--font-size-base); font-weight: var(--font-weight-semibold); }
.picker__hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.picker__list { display: grid; gap: var(--space-1, 4px); }
.item { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2); border-radius: var(--radius-sm); }
.item:hover { background: var(--color-surface-hover); }
.item__name { flex: 1; min-width: 0; font-size: var(--font-size-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.picker__empty { font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
</style>
