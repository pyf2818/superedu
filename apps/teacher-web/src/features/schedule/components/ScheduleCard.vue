<!-- 定时任务卡片：状态、触发规则、启停 / 立即运行 / 编辑 / 删除，历史可展开 -->
<template>
  <li class="sch__card">
    <div class="sch__cardHead">
      <div class="sch__cardTitle">
        <strong>{{ job.name }}</strong>
        <AppTag :tone="job.enabled ? 'success' : 'neutral'">{{ job.enabled ? '启用中' : '已停用' }}</AppTag>
        <AppTag v-if="job.lastStatus" :tone="runStatusTone(job.lastStatus)">{{ RUN_STATUS_LABEL[job.lastStatus] }}</AppTag>
      </div>
      <div class="sch__cardActs">
        <AppButton size="sm" variant="outline" :disabled="busy" @click="$emit('toggle', job)">
          {{ job.enabled ? '停用' : '启用' }}
        </AppButton>
        <AppButton size="sm" variant="outline" :disabled="busy" @click="$emit('run', job)">立即运行</AppButton>
        <AppButton size="sm" variant="outline" :disabled="busy" @click="$emit('edit', job)">编辑</AppButton>
        <AppButton size="sm" variant="outline" :disabled="busy" @click="$emit('remove', job)">删除</AppButton>
      </div>
    </div>
    <p class="sch__cardMeta">
      <span>{{ describeTrigger(job) }}</span>
      <span v-if="job.nextAt">下次：{{ formatWhen(job.nextAt) }}</span>
      <span v-else-if="job.lastRunAt">上次：{{ formatWhen(job.lastRunAt) }}</span>
      <span>已执行 {{ job.history.length }} 次</span>
    </p>
    <p class="sch__cardPrompt">{{ job.prompt }}</p>
    <button type="button" class="sch__historyToggle" @click="open = !open">
      {{ open ? '收起执行历史' : '查看执行历史' }}
    </button>
    <ul v-if="open" class="sch__history">
      <li v-if="job.history.length === 0" class="sch__historyEmpty">还没有执行记录。</li>
      <li v-for="(run, i) in shownHistory" :key="run.at + '-' + i" class="sch__historyItem">
        <AppTag :tone="runStatusTone(run.status)">{{ RUN_STATUS_LABEL[run.status] }}</AppTag>
        <span class="sch__historyWhen">{{ formatWhen(run.at) }}</span>
        <span class="sch__historyKind">{{ run.trigger === 'manual' ? '手动' : '定时' }}</span>
        <span v-if="run.taskId" class="sch__historyTask">{{ run.taskId }}</span>
        <span v-if="run.summary" class="sch__historyNote">{{ run.summary }}</span>
        <span v-else-if="run.error" class="sch__historyNote sch__historyNote--bad">{{ run.error }}</span>
      </li>
    </ul>
  </li>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { AppButton, AppTag } from '@superedu/ui';
import type { ScheduleJob } from '../types.ts';
import { describeTrigger, formatWhen, runStatusTone, RUN_STATUS_LABEL } from '../triggerLabel.ts';

const props = defineProps<{ job: ScheduleJob; busy: boolean }>();
defineEmits<{ toggle: [job: ScheduleJob]; run: [job: ScheduleJob]; edit: [job: ScheduleJob]; remove: [job: ScheduleJob] }>();

const open = ref(false);
// 最新在前，最多展示 20 条（服务端同样只保留最近 20 条）
const shownHistory = computed(() => props.job.history.slice().reverse());
</script>

<style scoped>
.sch__card { display: flex; flex-direction: column; gap: var(--space-2); padding: var(--space-4);
  border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-bg-elevated); }
.sch__cardHead { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--space-3); flex-wrap: wrap; }
.sch__cardTitle { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.sch__cardActs { display: flex; gap: var(--space-2); flex-wrap: wrap; }
.sch__cardMeta { display: flex; gap: var(--space-3); flex-wrap: wrap; margin: 0;
  font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.sch__cardPrompt { margin: 0; font-size: var(--font-size-sm); color: var(--color-text-secondary);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sch__historyToggle { align-self: flex-start; border: 0; background: none; padding: 0; cursor: pointer;
  font-size: var(--font-size-xs); color: var(--color-primary); }
.sch__history { list-style: none; margin: 0; padding: var(--space-2) 0 0;
  border-top: 1px dashed var(--color-border); display: flex; flex-direction: column; gap: var(--space-1); }
.sch__historyEmpty { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.sch__historyItem { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; font-size: var(--font-size-xs); }
.sch__historyWhen, .sch__historyKind, .sch__historyTask, .sch__historyNote { color: var(--color-text-secondary); }
.sch__historyTask { font-family: var(--font-family-mono, monospace); }
.sch__historyNote--bad { color: var(--color-danger); }
@media (max-width: 1080px) {
  .sch__cardHead { flex-direction: column; align-items: stretch; }
  .sch__cardActs { justify-content: flex-start; }
}
</style>
