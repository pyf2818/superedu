<!-- 近 14 天活动：练习题数与对话提问数都来自真实记录，空白日就是 0，不做平滑或补齐 -->
<template>
  <AppCard title="近 14 天活动" description="练习作答题数与助学对话提问数（按本地自然日统计）">
    <div class="chart">
      <div v-for="(day, index) in merged" :key="day.date" class="col" :title="day.date + '：练习 ' + day.questions + ' 题 · 对话 ' + day.tutor + ' 次'">
        <span class="col__bars">
          <span class="col__bar col__bar--quiz" :style="{ height: height(day.questions) }" />
          <span class="col__bar col__bar--tutor" :style="{ height: height(day.tutor) }" />
        </span>
        <span class="col__label" :class="{ 'col__label--on': showLabel(index) }">{{ day.date.slice(8) }}</span>
      </div>
    </div>
    <p class="legend">
      <span class="dot dot--quiz" />练习题数
      <span class="dot dot--tutor" />对话提问数
      <span class="hint">峰值 {{ peak }}（按最高一天等比缩放）· 横轴按日，标签为日号</span>
    </p>
  </AppCard>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { AppCard } from '@superedu/ui';
import type { StudyActivityDay } from '@superedu/sdk';

const props = defineProps<{ activity: StudyActivityDay[]; tutorDays: { date: string; count: number }[] }>();

const merged = computed(() => {
  const tutorByDate = new Map(props.tutorDays.map((d) => [d.date, d.count]));
  return props.activity.map((d) => ({ date: d.date, questions: d.questions, tutor: tutorByDate.get(d.date) ?? 0 }));
});

const peak = computed(() => Math.max(1, ...merged.value.map((d) => Math.max(d.questions, d.tutor))));

function height(value: number): string {
  if (!value) return '2px';
  return Math.round((value / peak.value) * 100) + '%';
}

/** 窄栏里 14 个日期标签会顶出横向滚动条：只显示首日、末日与每 4 天，其余留空 */
function showLabel(index: number): boolean {
  return index === 0 || index === merged.value.length - 1 || index % 4 === 0;
}
</script>

<style scoped>
.chart { display: flex; align-items: flex-end; gap: var(--space-1); height: 120px; padding-bottom: var(--space-2); }
.col { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: var(--space-1); height: 100%; }
.col__bars { display: flex; align-items: flex-end; gap: 2px; height: 100%; }
.col__bar { width: 6px; min-height: 2px; border-radius: 2px 2px 0 0; }
.col__bar--quiz { background: var(--color-primary); }
.col__bar--tutor { background: var(--color-warning, var(--color-text-tertiary)); }
.col__label { font-size: 9px; color: var(--color-text-tertiary); white-space: nowrap; visibility: hidden; }
.col__label--on { visibility: visible; }
.legend { display: flex; align-items: center; gap: var(--space-2); margin-top: var(--space-2); font-size: var(--font-size-xs); color: var(--color-text-secondary); flex-wrap: wrap; }
.dot { width: 8px; height: 8px; border-radius: 2px; }
.dot--quiz { background: var(--color-primary); }
.dot--tutor { background: var(--color-warning, var(--color-text-tertiary)); }
.hint { color: var(--color-text-tertiary); }
</style>