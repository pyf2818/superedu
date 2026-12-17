<!-- 任务与空间：按「概览 / 列表｜详情 / 回放」三层分区，用细线切开，运行态也据此逐条落位 -->
<template>
  <AppPage title="任务与空间" subtitle="Agent 任务的计划、产物与需要人工确认的动作">
    <div class="tsk">
      <!-- 分区一：概览条，先回答「现在有多少活、有几件在跑」 -->
      <header class="tsk__bar">
        <div class="tsk__stats">
          <div class="tsk__stat">
            <span class="tsk__statNum">{{ items.length }}</span>
            <span class="tsk__statLab">全部任务</span>
          </div>
          <div class="tsk__stat">
            <span class="tsk__statNum">{{ runningCount }}</span>
            <span class="tsk__statLab">进行中</span>
          </div>
          <div class="tsk__stat">
            <span class="tsk__statNum">{{ artifactCount }}</span>
            <span class="tsk__statLab">产物文件</span>
          </div>
        </div>
        <div class="tsk__tools">
          <span v-if="message" class="tsk__msg">{{ message }}</span>
          <select v-model="status" class="tsk__field" aria-label="按状态筛选">
            <option value="">全部状态</option>
            <option value="running">进行中</option>
            <option value="completed">已完成</option>
            <option value="failed">失败</option>
            <option value="cancelled">已取消</option>
          </select>
          <AppButton size="sm" variant="outline" :disabled="busy" @click="load">刷新</AppButton>
        </div>
      </header>

      <!-- 分区二：左列表、右详情，中间一条竖线分清边界 -->
      <div class="tsk__main" :style="{ '--tsk-list-width': listPx + 'px' }">
        <section class="tsk__pane tsk__pane--list">
          <h2 class="tsk__paneTitle">任务列表<span class="tsk__paneHint">共 {{ shown.length }} 条</span></h2>
          <ul class="tsk__list">
            <li v-for="task in shown" :key="task.id">
              <button
                type="button"
                class="tsk__item"
                :class="{ 'is-on': task.id === activeId }"
                @click="open(task.id)"
              >
                <span class="tsk__dot" :class="'tsk__dot--' + task.status" aria-hidden="true" />
                <span class="tsk__itemBody">
                  <span class="tsk__itemName">{{ task.intent || task.prompt.slice(0, 40) }}</span>
                  <span class="tsk__itemMeta">
                    <span class="tsk__badge" :class="'tsk__badge--' + task.status">{{ statusLabel(task.status) }}</span>
                    <span>{{ task.platform }}</span>
                    <span>{{ task.artifacts.length }} 个产物</span>
                  </span>
                </span>
              </button>
            </li>
          </ul>
          <p v-if="!items.length" class="tsk__empty">还没有任务：到工作伙伴里提交一次备课或课件需求，这里会出现完整轨迹。</p>
          <p v-else-if="!shown.length" class="tsk__empty">当前筛选没有任务。</p>
          <!-- 列表宽度可拖：任务名长短差很大，默认 320 不够时自己拉；窄屏单列时收起 -->
          <PaneResizeHandle v-model:width="listPx" class="tsk__handle"
            storage-key="superedu:tasks-list-width" :min="260" :max="520" :initial="320"
            edge="right" label="调整任务列表宽度" />
        </section>

        <section class="tsk__pane tsk__pane--detail">
          <div class="tsk__paneBody">
            <TaskDetail :task="detail" :busy="busy" @approve="decide('approve')" @reject="decide('reject')" @cancel="cancel" />
          </div>
        </section>
      </div>

      <!-- 分区三：任务回放单独一条，运行轨迹不跟详情挤在一起 -->
      <section class="tsk__pane tsk__pane--replay">
        <div class="tsk__paneBody">
          <ReplayPanel :task-id="activeId" :busy="busy" />
        </div>
      </section>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { AppButton, AppPage, PaneResizeHandle } from '@superedu/ui';
import { cancelTaskRun, decideTaskApproval, fetchTaskSnapshot, fetchTasks, type TaskListItem } from '@superedu/sdk';
import TaskDetail from './components/TaskDetail.vue';
import ReplayPanel from './components/ReplayPanel.vue';

const items = ref<TaskListItem[]>([]);
const detail = ref<TaskListItem | null>(null);
const activeId = ref('');
const status = ref('');
const busy = ref(false);
const message = ref('');
/** 左列表宽度：默认 320，拖过之后按本机记忆恢复 */
const listPx = ref(320);

const shown = computed(() => items.value.filter((t) => !status.value || t.status === status.value));
const runningCount = computed(() => items.value.filter((t) => t.status === 'running').length);
const artifactCount = computed(() => items.value.reduce((sum, t) => sum + t.artifacts.length, 0));

const STATUS_LABELS: Record<string, string> = {
  running: '进行中', completed: '已完成', failed: '失败', cancelled: '已取消', pending: '待确认',
};
function statusLabel(value: string): string {
  return STATUS_LABELS[value] ?? value;
}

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
/* 三块分区共用一套「标题栏 + 内容」的骨架，分隔靠 1px 线而不是阴影堆叠 */
.tsk {
  display: grid; gap: 0;
  border: 1px solid var(--color-border); border-radius: var(--radius-lg);
  background: var(--color-bg-elevated); overflow: hidden;
}

.tsk__bar {
  display: flex; align-items: center; justify-content: space-between; gap: var(--space-3);
  padding: 12px 16px; border-bottom: 1px solid var(--color-border); background: var(--color-tint);
  flex-wrap: wrap;
}
.tsk__stats { display: flex; align-items: baseline; gap: 24px; }
.tsk__stat { display: flex; align-items: baseline; gap: 6px; }
.tsk__statNum { font-size: 20px; font-weight: var(--font-weight-semibold); letter-spacing: -0.02em; color: var(--color-text-primary); }
.tsk__statLab { font-size: 11px; color: var(--color-text-tertiary); }
.tsk__tools { display: flex; align-items: center; gap: 8px; }
.tsk__msg { font-size: 11px; color: var(--color-text-tertiary); }
.tsk__field {
  height: 30px; padding: 0 10px; font-size: 12px; border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-bg-elevated); color: var(--color-text-primary);
}

.tsk__main { display: grid; grid-template-columns: var(--tsk-list-width, 320px) minmax(0, 1fr); min-height: 0; }
.tsk__pane { min-width: 0; display: flex; flex-direction: column; }
.tsk__pane--list { position: relative; border-right: 1px solid var(--color-border); }
.tsk__handle { z-index: 3; }
.tsk__pane--replay { border-top: 1px solid var(--color-border); }
.tsk__paneTitle {
  display: flex; align-items: baseline; gap: 8px; margin: 0; padding: 10px 16px;
  font-size: 12px; font-weight: var(--font-weight-semibold); letter-spacing: 0.02em;
  color: var(--color-text-secondary); border-bottom: 1px solid var(--color-border);
}
.tsk__paneHint { font-size: 11px; font-weight: 400; color: var(--color-text-tertiary); }
.tsk__paneBody { padding: 14px 16px; min-width: 0; }

.tsk__list { display: grid; gap: 2px; margin: 0; padding: 8px; list-style: none; max-height: 460px; overflow-y: auto; }
.tsk__item {
  display: flex; align-items: flex-start; gap: 10px; width: 100%; padding: 9px 10px;
  border: 1px solid transparent; border-radius: var(--radius-md); background: transparent;
  text-align: left; cursor: pointer; color: inherit; font: inherit;
}
.tsk__item:hover { background: var(--color-surface-hover); }
.tsk__item.is-on { background: var(--color-primary-soft); border-color: color-mix(in srgb, var(--color-primary) 34%, transparent); }
.tsk__dot { width: 7px; height: 7px; margin-top: 6px; border-radius: 50%; flex: none; background: var(--color-text-tertiary); }
.tsk__dot--running { background: var(--color-info); box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-info) 18%, transparent); }
.tsk__dot--completed { background: var(--color-success); }
.tsk__dot--failed { background: var(--color-danger); }
.tsk__itemBody { display: grid; gap: 4px; min-width: 0; }
.tsk__itemName { font-size: var(--font-size-sm); color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tsk__itemMeta { display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--color-text-tertiary); }
.tsk__badge { padding: 0 6px; border-radius: var(--radius-full); border: 1px solid var(--color-border); font-size: 10px; }
.tsk__badge--running { color: var(--color-info); border-color: color-mix(in srgb, var(--color-info) 40%, transparent); }
.tsk__badge--completed { color: var(--color-success); border-color: color-mix(in srgb, var(--color-success) 40%, transparent); }
.tsk__badge--failed { color: var(--color-danger); border-color: color-mix(in srgb, var(--color-danger) 40%, transparent); }
.tsk__empty { margin: 0; padding: 14px 16px; font-size: 11px; line-height: 1.7; color: var(--color-text-tertiary); }

@media (max-width: 960px) {
  .tsk__main { grid-template-columns: 1fr; }
  .tsk__pane--list { border-right: 0; border-bottom: 1px solid var(--color-border); }
  .tsk__handle { display: none; }
}
</style>