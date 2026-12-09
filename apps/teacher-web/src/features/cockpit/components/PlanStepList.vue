<!-- 演示清单：每一步都写清动作、风险级与预期影响，供人工逐条核对 -->
<template>
  <AppCard title="演示清单" :description="plan ? plan.goal : '尚未生成'">
    <p v-if="!plan" class="empty">输入操作目标后点击「生成演示清单」，这里会列出将要做出的每一步。清单只描述动作，不会真的操作电脑。</p>
    <div v-else class="steps">
      <div v-for="step in plan.steps" :key="step.id" class="steps__row" :class="{ steps__row_conf: step.needsApproval }">
        <div class="steps__head">
          <span class="steps__id">{{ step.id }}</span>
          <span class="steps__title">{{ step.title }}</span>
          <AppTag :tone="toneOf(step.level)">{{ step.level }}</AppTag>
          <AppTag v-if="step.needsApproval" tone="warning">需确认</AppTag>
        </div>
        <p class="steps__action">{{ step.action.kind }} · {{ step.action.target }} — {{ step.action.summary }}</p>
        <p class="steps__meta">预期：{{ step.expected }}</p>
        <p class="steps__meta">判定依据：{{ step.reason }}</p>
      </div>
    </div>
    <p v-if="plan" class="note">{{ plan.note }}</p>
  </AppCard>
</template>

<script setup lang="ts">
import { AppCard, AppTag } from '@superedu/ui';
import type { CockpitPlan } from '../../../app/api-client.ts';

defineProps<{ plan: CockpitPlan | null }>();

function toneOf(level: string): 'neutral' | 'primary' | 'success' | 'warning' | 'danger' {
  if (level === 'L0') return 'success';
  if (level === 'L1' || level === 'L2') return 'primary';
  if (level === 'L3') return 'warning';
  return 'danger';
}
</script>

<style scoped>
.empty { font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.steps { display: grid; gap: var(--space-3); }
.steps__row { border-left: 2px solid var(--color-border); padding-left: var(--space-3); }
.steps__row_conf { border-left-color: var(--color-warning); }
.steps__head { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.steps__id { font-family: var(--font-mono); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.steps__title { font-size: var(--font-size-sm); font-weight: 600; }
.steps__action, .steps__meta { margin: 4px 0 0; font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.note { margin-top: var(--space-3); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
