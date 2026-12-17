<!-- 任务详情：计划、产物、人工确认与取消；状态与事件由后端快照提供 -->
<template>
  <AppCard :title="task ? task.intent : '任务详情'">
    <p v-if="!task" class="hint">在左侧选择一条任务，查看计划、产物与需要确认的动作。</p>
    <template v-else>
      <p class="hint">
        {{ task.platform }} · 状态 {{ task.status }} · 模型 {{ task.model || '离线脚本模型' }}
        <template v-if="task.updatedAt"> · 更新 {{ new Date(task.updatedAt).toLocaleString() }}</template>
      </p>
      <ol class="plan">
        <li v-for="step in task.plan" :key="step.id" class="step" :class="'step--' + step.status">
          <span class="step__title">{{ step.title }}</span>
          <span class="step__status">{{ step.status }}</span>
          <span v-if="step.note" class="step__note">{{ step.note }}</span>
        </li>
      </ol>
      <ul v-if="task.artifacts.length" class="arts">
        <li v-for="art in task.artifacts" :key="art.url">
          <a class="link" :href="art.url" target="_blank" rel="noreferrer">{{ art.name || art.url }}</a>
        </li>
      </ul>
      <p v-if="task.approval" class="warn">该任务有一步需要人工确认：{{ task.approval.action }}</p>
      <div class="acts">
        <AppButton size="sm" variant="outline" :disabled="busy || !task.approval" @click="emit('approve')">同意并继续</AppButton>
        <AppButton size="sm" variant="outline" :disabled="busy || !task.approval" @click="emit('reject')">拒绝该动作</AppButton>
        <AppButton size="sm" variant="ghost" :disabled="busy || task.status !== 'running'" @click="emit('cancel')">取消任务</AppButton>
      </div>
      <pre v-if="task.summary" class="summary">{{ task.summary }}</pre>
    </template>
  </AppCard>
</template>

<script setup lang="ts">
import { AppButton, AppCard } from '@superedu/ui';
import type { TaskListItem } from '@superedu/sdk';

defineProps<{ task: TaskListItem | null; busy: boolean }>();
const emit = defineEmits<{ approve: []; reject: []; cancel: [] }>();
</script>

<style scoped>
.plan { display: grid; gap: var(--space-1); margin: 0 0 var(--space-2); padding-left: var(--space-4); }
.step { display: flex; gap: var(--space-2); align-items: baseline; font-size: var(--font-size-sm); }
.step__status { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.step__note { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.step--done .step__title { color: var(--color-text-secondary); }
.arts { margin: 0 0 var(--space-2); padding-left: var(--space-4); font-size: var(--font-size-xs); }
.link { color: var(--color-primary); }
.acts { display: flex; gap: var(--space-2); flex-wrap: wrap; margin-top: var(--space-2); }
.warn { font-size: var(--font-size-xs); color: var(--color-warning, var(--color-text-primary)); }
.summary { margin-top: var(--space-2); padding: var(--space-2); font-size: var(--font-size-xs);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); white-space: pre-wrap; }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); margin-bottom: var(--space-2); }
</style>
