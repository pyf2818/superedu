<!-- 用量与成本概览：只呈现真实记录，并提供口径说明 -->
<template>
  <div class="cards">
    <AppCard title="任务数">
      <p class="num">{{ report.tasks.total }}</p>
      <p class="hint">最近 {{ report.windowDays }} 天提交的任务</p>
    </AppCard>
    <AppCard title="工具调用">
      <p class="num">{{ report.tools.calls }}</p>
      <p class="hint">失败 {{ report.tools.failed }} 次 · 平均 {{ report.tools.avgLatencyMs }} ms</p>
    </AppCard>
    <AppCard title="输出字符数">
      <p class="num">{{ report.output.chars }}</p>
      <p class="hint">近似规模，不是 token 计费数</p>
    </AppCard>
    <AppCard title="平台分布">
      <ul class="list">
        <li v-for="row in report.tasks.byPlatform" :key="row.platform">
          <span class="mono">{{ row.platform }}</span><span class="count">{{ row.count }}</span>
        </li>
        <li v-if="!report.tasks.byPlatform.length" class="hint">窗口内没有任务提交记录。</li>
      </ul>
    </AppCard>
    <AppCard title="工具 Top">
      <ul class="list">
        <li v-for="row in report.tools.byTool.slice(0, 6)" :key="row.tool">
          <span class="mono">{{ row.tool }}</span><span class="count">{{ row.calls }} 次 · {{ row.avgLatencyMs }} ms</span>
        </li>
        <li v-if="!report.tools.byTool.length" class="hint">没有读到落盘事件帧。</li>
      </ul>
    </AppCard>
  </div>

  <AppCard title="口径说明" description="数字必须有出处：没有记录就不做趋势外推">
    <ul class="notes">
      <li v-for="note in report.notes" :key="note">{{ note }}</li>
    </ul>
  </AppCard>
</template>

<script setup lang="ts">
import { AppCard } from '@superedu/ui';
import type { UsageReport } from '../../../app/api-client.ts';

defineProps<{ report: UsageReport }>();
</script>

<style scoped>
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: var(--space-4); margin-bottom: var(--space-4); }
.num { margin: 0; font-size: 1.6rem; font-weight: 600; }
.hint { margin: var(--space-1) 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.list li { display: flex; justify-content: space-between; gap: var(--space-2); font-size: var(--font-size-sm); }
.mono { font-family: var(--font-mono); font-size: var(--font-size-xs); }
.count { color: var(--color-text-secondary); font-size: var(--font-size-xs); }
.notes { margin: 0; padding-left: var(--space-4); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
