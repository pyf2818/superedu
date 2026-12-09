<template>
  <div class="runner">
    <ComposerBox v-model="draft" :placeholder="placeholder" @submit="submit">
      <template #left>
        <AppButton size="sm" variant="soft" icon="nib">自动执行</AppButton>
        <label class="runner__check">
          <input v-model="planApprovalRequired" type="checkbox" />
          <span>计划需先确认</span>
        </label>
      </template>
      <template #footer>
        <span>工作区：../superedu-workspace · {{ modelLabel }}</span>
        <span>{{ statusText }}</span>
      </template>
    </ComposerBox>

    <KbPicker v-model="kbBaseIds" :bases="bases" />
    <AgentApprovalCard v-if="task.approval" :approval="task.approval" @decide="emit('decide', $event)" />
    <AgentPlanPanel v-if="task.plan.length" :steps="task.plan" />
    <AgentOutputStream :text="task.output" :live="live" />
    <AgentActivityFeed :events="task.events" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { AgentActivityFeed, AgentApprovalCard, AgentOutputStream, AgentPlanPanel, AppButton, ComposerBox } from '@superedu/ui';
import type { ApprovalDecision, KbBase } from '../../../app/api-client.ts';
import type { AgentTaskState } from '../../../shared/useAgentTask.ts';
import KbPicker from './KbPicker.vue';

const props = withDefaults(defineProps<{ task: AgentTaskState; bases: KbBase[]; initialPrompt?: string; live?: boolean }>(), {
  initialPrompt: '',
  live: false,
});

const emit = defineEmits<{
  submit: [payload: { prompt: string; kbBaseIds: string[]; planApprovalRequired: boolean }];
  decide: [decision: ApprovalDecision];
}>();

const draft = ref('');
const kbBaseIds = ref<string[]>([]);
const planApprovalRequired = ref(false);

watch(() => props.initialPrompt, (value) => { if (value && !draft.value) draft.value = value; }, { immediate: true });

const placeholder = '例如：为《Python 程序设计基础》设计一节「函数定义与调用」的教案，并生成配套课堂课件';

const statusText = computed(() => {
  const map: Record<string, string> = {
    created: '待提交',
    running: '执行中',
    awaiting_approval: '等待确认',
    paused: '已暂停',
    completed: '已完成',
    failed: '失败',
    needs_revision: '待修订',
  };
  return map[props.task.status] ?? props.task.status;
});

const modelLabel = computed(() => props.task.model || '离线脚本模型');

function submit(value: string): void {
  emit('submit', { prompt: value, kbBaseIds: kbBaseIds.value, planApprovalRequired: planApprovalRequired.value });
  draft.value = '';
}
</script>

<style scoped>
.runner { display: grid; gap: var(--space-5); align-content: start; }
.runner__check { display: inline-flex; align-items: center; gap: var(--space-1, 4px); font-size: var(--font-size-xs); color: var(--color-text-secondary); }
</style>
