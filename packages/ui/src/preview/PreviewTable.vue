<!--
  统一表格预览：CSV/TSV 文本直接解析渲染，斑马纹 + 表头吸顶。
  解析失败（无正文）给中文说明，不假装有空表。
-->
<template>
  <div class="pt">
    <p v-if="error" class="pt__state pt__state--err">{{ error }}</p>
    <p v-else-if="!table.header.length" class="pt__state">{{ empty }}</p>
    <div v-else class="pt__scroll">
      <table class="pt__table">
        <thead>
          <tr><th v-for="(col, i) in table.header" :key="i" scope="col">{{ col }}</th></tr>
        </thead>
        <tbody>
          <tr v-for="(row, r) in shown" :key="r">
            <td v-for="(cell, c) in padded(row)" :key="c">{{ cell }}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="truncatedCount > 0" class="pt__more">仅显示前 {{ MAX_ROWS }} 行，完整内容请下载原件</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { parseSimpleTable } from './preview-meta.ts';

const props = withDefaults(defineProps<{
  text: string;
  empty?: string;
}>(), { empty: '这份表格没有可显示的内容' });

/** 上限截断：渲染上千行的表格会把预览卡死，截断处写明行数 */
const MAX_ROWS = 500;
const table = computed(() => parseSimpleTable(props.text, MAX_ROWS + 1));
const shown = computed(() => table.value.rows.slice(0, MAX_ROWS));
const truncatedCount = computed(() => Math.max(0, table.value.rows.length - MAX_ROWS));
const error = computed(() => (props.text.trim() ? '' : ''));

function padded(row: string[]): string[] {
  const width = table.value.header.length;
  if (!width || row.length >= width) return row;
  return [...row, ...Array<string>(width - row.length).fill('')];
}
</script>

<style scoped>
.pt { min-height: 0; }
.pt__state { margin: 0; padding: 14px 16px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); text-align: center; }
.pt__state--err { color: var(--color-danger); }
.pt__scroll {
  max-height: 100%; overflow: auto; border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  background: var(--color-surface);
}
.pt__table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: var(--font-size-xs); }
.pt__table th, .pt__table td {
  padding: 5px 10px; text-align: left; border-bottom: 1px solid var(--color-border);
  white-space: nowrap; max-width: 360px; overflow: hidden; text-overflow: ellipsis;
}
.pt__table th {
  position: sticky; top: 0; z-index: 1;
  background: var(--color-bg-elevated); color: var(--color-text-primary);
  font-weight: var(--font-weight-medium); border-bottom: 1px solid var(--color-border-strong);
}
/* 斑马纹：奇数行浅一档，长表不花眼 */
.pt__table tbody tr:nth-child(odd) { background: var(--color-surface-hover); }
.pt__table tbody tr:hover { background: var(--color-primary-soft); }
.pt__more { margin: 0; padding: 8px 12px; font-size: 11px; color: var(--color-text-tertiary); border-top: 1px solid var(--color-border); }
</style>
