<template>
  <section class="approval">
    <header class="approval__head">
      <span class="approval__level">{{ approval.level }}</span>
      <h3 class="approval__title">需要你确认后才会继续</h3>
    </header>
    <p class="approval__action">{{ approval.action }}</p>
    <pre class="approval__preview">{{ approval.preview }}</pre>
    <div class="approval__acts">
      <AppButton size="sm" @click="emit('decide', 'approve')">仅本次批准</AppButton>
      <AppButton size="sm" variant="soft" @click="emit('decide', 'approve_session')">本会话内都批准</AppButton>
      <AppButton size="sm" variant="outline" @click="emit('decide', 'read_only')">只读继续</AppButton>
      <AppButton size="sm" variant="ghost" @click="emit('decide', 'reject')">拒绝</AppButton>
    </div>
    <p class="approval__note">高风险动作（L3）必须人工确认；被拒绝的动作不会执行，任务会继续其余步骤。</p>
  </section>
</template>

<script setup lang="ts">
import type { RiskLevel } from '@superedu/sdk';
import AppButton from '../primitives/AppButton.vue';

defineProps<{ approval: { action: string; level: RiskLevel; preview: string } }>();
const emit = defineEmits<{ decide: [decision: 'approve' | 'approve_session' | 'reject' | 'read_only'] }>();
</script>

<style scoped>
.approval { display: grid; gap: var(--space-2); padding: var(--space-3);
  border: 1px solid var(--color-warning); border-radius: var(--radius-md); background: var(--color-surface); }
.approval__head { display: flex; align-items: center; gap: var(--space-2); }
.approval__level { padding: 0 var(--space-2); border-radius: var(--radius-xs);
  background: var(--color-code-bg); color: var(--color-warning); font-size: var(--font-size-xs); }
.approval__title { font-size: var(--font-size-base); font-weight: var(--font-weight-semibold); }
.approval__action { font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.approval__preview { margin: 0; padding: var(--space-2); max-height: 120px; overflow: auto;
  background: var(--color-code-bg); border-radius: var(--radius-xs); font-size: var(--font-size-xs); white-space: pre-wrap; }
.approval__acts { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.approval__note { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
