<template>
  <section class="approval">
    <span class="approval__level">{{ approval.level }}</span>
    <div class="approval__main">
      <p class="approval__action">{{ approval.action }}</p>
      <pre v-if="approval.preview" class="approval__preview">{{ approval.preview }}</pre>
    </div>
    <div class="approval__acts">
      <AppButton size="sm" @click="emit('decide', 'approve')">批准</AppButton>
      <AppButton size="sm" variant="soft" title="本会话内相同动作不再询问" @click="emit('decide', 'approve_session')">本会话</AppButton>
      <AppButton size="sm" variant="outline" title="先只读看看，不执行这个动作" @click="emit('decide', 'read_only')">只读</AppButton>
      <AppButton size="sm" variant="ghost" @click="emit('decide', 'reject')">拒绝</AppButton>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { RiskLevel } from '@superedu/sdk';
import AppButton from '../primitives/AppButton.vue';

defineProps<{ approval: { action: string; level: RiskLevel; preview: string } }>();
const emit = defineEmits<{ decide: [decision: 'approve' | 'approve_session' | 'reject' | 'read_only'] }>();
</script>

<style scoped>
/* 紧凑内联审批条：不再占满整行大卡片，跟对话行同高，操作收在右侧一行 */
.approval {
  display: flex; align-items: flex-start; gap: var(--space-2);
  padding: 6px 8px; border: 1px solid var(--color-warning); border-left-width: 3px;
  border-radius: var(--radius-sm); background: var(--color-surface);
}
.approval__level { flex: none; padding: 1px 6px; border-radius: var(--radius-xs);
  background: var(--color-code-bg); color: var(--color-warning); font-size: 10px; line-height: 1.6; }
.approval__main { flex: 1 1 auto; min-width: 0; display: grid; gap: 2px; }
.approval__action { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.approval__preview { margin: 0; padding: 3px 6px; max-height: 52px; overflow: auto;
  background: var(--color-code-bg); border-radius: var(--radius-xs); font-size: 11px; line-height: 1.5; white-space: pre-wrap; }
.approval__acts { flex: none; display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
/* 审批按钮再压小一号：这是流程内的一行，不是弹窗 */
.approval__acts :deep(.btn--sm) { height: 24px; padding: 0 8px; font-size: 11px; border-radius: var(--radius-xs); }
</style>
