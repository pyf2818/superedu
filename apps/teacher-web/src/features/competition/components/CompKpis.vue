<!-- 顶部四个数字：源、节点、待核对、上次采集；数字下方一行说明它到底算的是什么 -->
<template>
  <div class="kpis">
    <div class="kpi"><span class="kpi__label">信息源</span><strong>{{ sources }}</strong>
      <span class="kpi__sub">{{ failed }} 个待修</span></div>
    <div class="kpi"><span class="kpi__label">可确认节点</span><strong>{{ nodes }}</strong>
      <span class="kpi__sub">含缺年份节点</span></div>
    <div class="kpi"><span class="kpi__label">待核对日期</span><strong>{{ needsReview }}</strong>
      <span class="kpi__sub">原文未精确到天</span></div>
    <div class="kpi"><span class="kpi__label">上次采集</span><strong class="kpi__time">{{ lastRunText }}</strong>
      <span class="kpi__sub">按源记录成功与失败</span></div>
  </div>
</template>

<script setup lang="ts">
defineProps<{ sources: number; failed: number; nodes: number; needsReview: number; lastRunText: string }>();
</script>

<style scoped>
.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: var(--space-2); margin: var(--space-4) 0; }
.kpi { display: grid; gap: 2px; padding: var(--space-3) var(--space-2); border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface); }
.kpi__label { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.kpi strong { font-size: var(--font-size-xl); font-weight: var(--font-weight-bold); line-height: 1.15; }
.kpi__time { font-size: var(--font-size-base) !important; }
.kpi__sub { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>