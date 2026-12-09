<!-- 执行决定卡：措辞必须与事实一致——批准不等于已执行 -->
<template>
  <AppCard title="执行决定" description="批准只代表允许执行，不等于已经执行">
    <p v-if="!plan" class="empty">先生成演示清单，再决定是否允许执行。</p>
    <div v-else class="body">
      <p class="line">清单文件：{{ planFile }}</p>
      <p class="line">共 {{ plan.steps.length }} 步，其中 {{ plan.approvals }} 步需人工确认</p>
      <div class="actions">
        <AppButton size="sm" variant="outline" :disabled="busy" @click="emit('decide', 'reject')">拒绝</AppButton>
        <AppButton size="sm" :disabled="busy" @click="emit('decide', 'approve')">批准执行</AppButton>
      </div>
      <p v-if="result" class="result">{{ result }}</p>
      <p class="warn">真实桌面通道未接入前，任何「已操作电脑」的说法都不成立；批准决定会写入审计日志。</p>
    </div>
  </AppCard>
</template>

<script setup lang="ts">
import { AppButton, AppCard } from '@superedu/ui';
import type { CockpitPlan } from '../../../app/api-client.ts';

defineProps<{ plan: CockpitPlan | null; planFile: string; busy: boolean; result: string }>();
const emit = defineEmits<{ decide: [decision: 'approve' | 'reject'] }>();
</script>

<style scoped>
.empty { font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.body { display: grid; gap: var(--space-2); }
.line { margin: 0; font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.actions { display: flex; gap: var(--space-2); }
.result { margin: 0; font-size: var(--font-size-xs); color: var(--color-warning); }
.warn { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
