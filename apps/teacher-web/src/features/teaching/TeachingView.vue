<template>
  <AppPage :title="PAGE_TITLE" :description="PAGE_DESC">
    <template #actions>
      <AppTag :tone="statusTone">{{ statusLabel }}</AppTag>
      <AppButton v-if="active && task.state.taskId" size="sm" variant="outline" @click="task.cancel()">停止</AppButton>
    </template>

    <p v-if="task.state.error" class="banner">{{ task.state.error }}</p>

    <div class="layout">
      <div class="layout__main">
        <TaskRunner
          :task="task.state"
          :bases="bases"
          :initial-prompt="initialPrompt"
          :live="active"
          @submit="onSubmit"
          @decide="task.decide"
        />
      </div>
      <aside class="layout__side">
        <ArtifactPanel :artifacts="task.state.artifacts" />
        <AppCard title="证据来源">{{ citationText }}</AppCard>
      </aside>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { AppButton, AppCard, AppPage, AppTag } from '@superedu/ui';
import { fetchKbBases, type KbBase } from '../../app/api-client.ts';
import { useAgentTask } from '../../shared/useAgentTask.ts';
import ArtifactPanel from './components/ArtifactPanel.vue';
import TaskRunner from './components/TaskRunner.vue';

const PAGE_TITLE = '教学 Agent · 备课工作台';
const PAGE_DESC = '输入教学需求：Agent 会先检索知识库取证，再产出教案与可运行的单文件课件，并逐项自检后才交付。';

const route = useRoute();
const task = useAgentTask();
const bases = ref<KbBase[]>([]);

const initialPrompt = computed(() => (typeof route.query.prompt === 'string' ? route.query.prompt : ''));

const active = computed(() => task.state.busy || task.state.status === 'running');

const statusLabel = computed(() => {
  const map: Record<string, string> = {
    created: '待提交', running: '执行中', awaiting_approval: '等待确认', paused: '已暂停',
    completed: '已完成', failed: '失败', needs_revision: '待修订',
  };
  return map[task.state.status] ?? task.state.status;
});

const statusTone = computed<'neutral' | 'primary' | 'success' | 'warning' | 'danger'>(() => {
  if (task.state.status === 'completed') return 'success';
  if (task.state.status === 'failed') return 'danger';
  if (task.state.status === 'awaiting_approval') return 'warning';
  if (task.state.status === 'running') return 'primary';
  return 'neutral';
});

const citationText = computed(() => {
  if (!task.state.citations.length) return '本次任务尚未检索到证据（可先上传教材或课程标准）。';
  return task.state.citations.map((item, index) => '[' + (index + 1) + '] ' + item.docTitle).join('\n');
});

function onSubmit(payload: { prompt: string; kbBaseIds: string[]; planApprovalRequired: boolean }): void {
  void task.start({ platform: 'teaching', prompt: payload.prompt, kbBaseIds: payload.kbBaseIds, planApprovalRequired: payload.planApprovalRequired, sandbox: 'workspace-write' });
}

onMounted(async () => {
  try {
    const res = await fetchKbBases();
    bases.value = res.items;
  } catch {
    bases.value = [];
  }
});

onBeforeUnmount(() => task.dispose());
</script>

<style scoped>
.layout { display: grid; grid-template-columns: minmax(0, 2fr) minmax(280px, 1fr); gap: var(--space-6); align-items: start; }
@media (max-width: 1080px) { .layout { grid-template-columns: minmax(0, 1fr); } }
.layout__side { display: grid; gap: var(--space-4); position: sticky; top: var(--space-4); }
.banner { padding: var(--space-3); border-radius: var(--radius-sm); background: var(--color-code-bg);
  color: var(--color-danger); font-size: var(--font-size-sm); }
.layout__side :deep(.card) { white-space: pre-wrap; }
</style>
