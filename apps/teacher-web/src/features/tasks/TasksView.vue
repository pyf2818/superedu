<!-- 任务与空间：任务列表 + 详情 + 人工确认；列表为空时明确说明，不放假数据 -->
<template>
  <AppPage title="任务与空间" subtitle="Agent 任务的计划、产物与需要人工确认的动作">
    <p v-if="message" class="hint">{{ message }}</p>
    <div class="grid">
      <AppCard title="任务列表">
        <div class="row">
          <select v-model="status" class="field">
            <option value="">全部状态</option>
            <option value="running">进行中</option>
            <option value="done">已完成</option>
            <option value="failed">失败</option>
            <option value="cancelled">已取消</option>
          </select>
          <AppButton size="sm" variant="outline" :disabled="busy" @click="load">刷新</AppButton>
        </div>
        <ul class="list">
          <li v-for="task in shown" :key="task.id" class="item" :class="{ 'item--on': task.id === activeId }">
            <button class="item__main" type="button" @click="open(task.id)">
              <span class="item__name">{{ task.intent || task.prompt.slice(0, 40) }}</span>
              <span class="item__meta">{{ task.platform }} · {{ task.status }} · {{ task.artifacts.length }} 个产物</span>
            </button>
          </li>
        </ul>
        <p v-if="!items.length" class="hint">还没有任务：到「教学 Agent」提交一次备课或课件需求后，这里会出现完整轨迹。</p>
        <p v-else-if="!shown.length" class="hint">当前筛选没有任务。</p>
      </AppCard>
      <TaskDetail :task="detail" :busy="busy" @approve="decide('approve')" @reject="decide('reject')" @cancel="cancel" />
    </div>
    <ReplayPanel :task-id="activeId" :busy="busy" />
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { AppButton, AppCard, AppPage } from '@superedu/ui';
import { cancelTaskRun, decideTaskApproval, fetchTaskSnapshot, fetchTasks, type TaskListItem } from '@superedu/sdk';
import TaskDetail from './components/TaskDetail.vue';
import ReplayPanel from './components/ReplayPanel.vue';

const items = ref<TaskListItem[]>([]);
const detail = ref<TaskListItem | null>(null);
const activeId = ref('');
const status = ref('');
const busy = ref(false);
const message = ref('');

const shown = computed(() => items.value.filter((t) => !status.value || t.status === status.value));

async function load(): Promise<void> {
  busy.value = true;
  try {
    const data = await fetchTasks();
    items.value = data.items;
    message.value = '共 ' + items.value.length + ' 条任务';
    if (activeId.value) await open(activeId.value);
  } catch (err) {
    message.value = '读取任务失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function open(taskId: string): Promise<void> {
  activeId.value = taskId;
  try {
    detail.value = await fetchTaskSnapshot(taskId);
  } catch (err) {
    message.value = '读取任务详情失败：' + (err as Error).message;
  }
}

async function decide(decision: 'approve' | 'reject'): Promise<void> {
  const approval = detail.value?.approval;
  if (!approval || !detail.value) return;
  busy.value = true;
  try {
    await decideTaskApproval(detail.value.id, approval.approvalId, decision);
    message.value = decision === 'approve' ? '已同意该动作' : '已拒绝该动作';
    await load();
  } catch (err) {
    message.value = '确认失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function cancel(): Promise<void> {
  if (!detail.value) return;
  busy.value = true;
  try {
    await cancelTaskRun(detail.value.id);
    message.value = '已请求取消任务';
    await load();
  } catch (err) {
    message.value = '取消失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

onMounted(() => { load(); });
</script>

<style scoped>
.grid { display: grid; grid-template-columns: minmax(280px, 1fr) minmax(320px, 1.3fr); gap: var(--space-4); align-items: start; }
.row { display: flex; gap: var(--space-2); align-items: center; margin-bottom: var(--space-2); }
.field { padding: var(--space-2); font-size: var(--font-size-sm); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text); }
.list { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.item { border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.item--on { border-color: var(--color-primary); }
.item__main { width: 100%; display: grid; gap: 2px; padding: var(--space-2); text-align: left;
  background: none; border: 0; cursor: pointer; color: inherit; }
.item__name { font-size: var(--font-size-sm); }
.item__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
@media (max-width: 960px) { .grid { grid-template-columns: 1fr; } }
</style>
