<!-- 数据表格：办公 Agent 的汇总/比对结果展示；数字右对齐，超宽横向滚动不撑破布局 -->
<template>
  <div class="dt">
    <table class="dt__table">
      <thead>
        <tr>
          <th v-for="(col, i) in columns" :key="'h' + i" :class="{ 'dt__num': align(i) }">{{ col }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, r) in rows" :key="'r' + r">
          <td v-for="(cell, i) in row" :key="'c' + i" :class="{ 'dt__num': align(i) }">{{ cell }}</td>
        </tr>
      </tbody>
    </table>
    <p v-if="!rows.length" class="dt__empty">{{ empty }}</p>
  </div>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{ columns: string[]; rows: string[][]; empty?: string; numeric?: number[] }>(), {
  empty: '暂无数据',
});

/** 数值列判定：优先用外部指定的列号，否则按首行数据自动判断，展示层不猜业务含义只做对齐 */
function align(index: number): boolean {
  if (props.numeric?.length) return props.numeric.includes(index);
  const sample = props.rows.find((row) => (row[index] ?? '') !== '')?.[index] ?? '';
  return /^-?\d+(\.\d+)?$/.test(sample.trim());
}
</script>

<style scoped>
.dt { overflow: auto; max-height: 320px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.dt__table { width: 100%; border-collapse: collapse; font-size: var(--font-size-sm); }
.dt__table th, .dt__table td { padding: 6px var(--space-3); text-align: left; white-space: nowrap;
  border-bottom: 1px solid var(--color-border); }
.dt__table th { position: sticky; top: 0; background: var(--color-bg-elevated, var(--color-surface)); font-weight: var(--font-weight-semibold);
  color: var(--color-text-secondary); }
.dt__table tr:last-child td { border-bottom: none; }
.dt__num { text-align: right; font-variant-numeric: tabular-nums; }
.dt__empty { padding: var(--space-3); color: var(--color-text-tertiary); font-size: var(--font-size-sm); }
</style>
