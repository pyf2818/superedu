<template>
  <section class="plan">
    <header class="plan__head">
      <h3 class="plan__title">{{ title }}</h3>
      <span class="plan__count">{{ doneCount }}/{{ steps.length }}</span>
    </header>
    <ol class="plan__list">
      <li v-for="step in steps" :key="step.id" class="step" :class="'step--' + step.status">
        <span class="step__dot" aria-hidden="true" />
        <div class="step__body">
          <p class="step__title">{{ step.title }}</p>
          <p class="step__accept">验收：{{ step.acceptance }}</p>
        </div>
        <AppTag :tone="toneOf(step.status)">{{ labelOf(step.status) }}</AppTag>
      </li>
    </ol>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { PlanStep } from '@superedu/sdk';
import AppTag from '../primitives/AppTag.vue';

const props = withDefaults(defineProps<{ steps: PlanStep[]; title?: string }>(), { title: '执行计划' });

const doneCount = computed(() => props.steps.filter((s) => s.status === 'done').length);

function labelOf(status: PlanStep['status']): string {
  if (status === 'doing') return '进行中';
  if (status === 'done') return '已完成';
  if (status === 'blocked') return '待修订';
  return '待执行';
}
function toneOf(status: PlanStep['status']): 'neutral' | 'primary' | 'success' | 'warning' {
  if (status === 'doing') return 'primary';
  if (status === 'done') return 'success';
  if (status === 'blocked') return 'warning';
  return 'neutral';
}
</script>

<style scoped>
.plan { display: grid; gap: var(--space-2); }
.plan__head { display: flex; align-items: baseline; justify-content: space-between; }
.plan__title { font-size: var(--font-size-base); font-weight: var(--font-weight-semibold); }
.plan__count { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.plan__list { display: grid; gap: var(--space-1, 4px); }
.step { display: flex; align-items: flex-start; gap: var(--space-2); padding: var(--space-2); border-radius: var(--radius-sm); }
.step--doing { background: var(--color-primary-soft); }
.step__dot { width: 8px; height: 8px; margin-top: 6px; border-radius: var(--radius-full); background: var(--color-border-strong); flex: none; }
.step--doing .step__dot { background: var(--color-primary); }
.step--done .step__dot { background: var(--color-success); }
.step--blocked .step__dot { background: var(--color-warning); }
.step__body { flex: 1; min-width: 0; }
.step__title { font-size: var(--font-size-base); color: var(--color-text-primary); }
.step__accept { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
