<!-- 工具条：搜索（名字+正文）、类型筛选、列表/网格切换。三件事都只发事件 -->
<template>
  <div class="bar">
    <label class="bar__search">
      <AppIcon name="search" :size="15" />
      <input
        :value="keyword" type="search" placeholder="搜索文件名称或正文" autocomplete="off"
        @input="emit('search', ($event.target as HTMLInputElement).value)"
      />
      <button v-if="keyword" type="button" class="bar__clear" title="清空" @click="emit('search', '')">
        <AppIcon name="close" :size="12" />
      </button>
    </label>
    <label class="bar__filter">
      <AppIcon name="filter" :size="14" />
      <select :value="type" @change="emit('type', ($event.target as HTMLSelectElement).value)">
        <option value="">全部类型</option>
        <option value="doc">文档</option>
        <option value="sheet">表格</option>
        <option value="text">文本</option>
        <option value="html">网页</option>
        <option value="binary">其他</option>
      </select>
    </label>
    <div class="bar__modes" role="group" aria-label="视图">
      <button type="button" class="bar__mode" :class="{ 'bar__mode--on': mode === 'list' }" title="列表" @click="emit('mode', 'list')">
        <AppIcon name="list" :size="15" />
      </button>
      <button type="button" class="bar__mode" :class="{ 'bar__mode--on': mode === 'grid' }" title="网格" @click="emit('mode', 'grid')">
        <AppIcon name="grid" :size="15" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { AppIcon } from '@superedu/ui';

defineProps<{ keyword: string; type: string; mode: 'list' | 'grid' }>();

const emit = defineEmits<{
  search: [text: string];
  type: [type: string];
  mode: [mode: 'list' | 'grid'];
}>();
</script>

<style scoped>
.bar { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.bar__search { display: flex; flex: 1 1 260px; align-items: center; gap: 6px; padding: 0 8px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); }
.bar__search input { flex: 1; min-width: 0; padding: 7px 0; font-size: var(--font-size-sm); color: var(--color-text-primary); background: transparent; border: 0; outline: none; }
.bar__clear { display: inline-flex; padding: 2px; color: var(--color-text-tertiary); background: transparent; border: 0; border-radius: 4px; cursor: pointer; }
.bar__filter { display: flex; align-items: center; gap: 4px; padding: 0 8px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.bar__filter select { padding: 7px 0; font-size: var(--font-size-sm); color: var(--color-text-secondary); background: transparent; border: 0; outline: none; cursor: pointer; }
.bar__modes { display: flex; gap: 2px; padding: 2px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.bar__mode { display: inline-flex; padding: 4px 6px; color: var(--color-text-tertiary); background: transparent; border: 0; border-radius: 4px; cursor: pointer; }
.bar__mode--on { background: var(--color-surface-2, rgba(0, 0, 0, 0.06)); color: var(--color-text-primary); }
</style>