<!-- 定时任务页：列表 + 新建/编辑 + 启停 + 执行历史 -->
<template>
  <AppPage title="定时任务" subtitle="设定启动时间与任务内容，到点由系统自动运行一轮 Agent 任务">
    <div class="sch">
      <header class="sch__bar">
        <span v-if="message" class="sch__msg" :class="{ 'sch__msg--bad': messageBad }">{{ message }}</span>
        <AppButton size="sm" variant="outline" :disabled="busy" @click="load">刷新</AppButton>
        <AppButton size="sm" variant="primary" :disabled="busy" @click="startCreate">新建任务</AppButton>
      </header>

      <ScheduleForm
        v-if="formOpen"
        :editing="editing"
        :busy="busy"
        @submit="onSubmit"
        @cancel="closeForm"
      />

      <p v-if="loading" class="sch__msg">读取中…</p>
      <p v-else-if="!jobs.length" class="sch__msg">还没有定时任务。点「新建任务」，设定一个到点自动执行的教学任务。</p>
      <ul v-else class="sch__list">
        <ScheduleCard
          v-for="job in jobs"
          :key="job.id"
          :job="job"
          :busy="busy"
          @toggle="onToggle"
          @run="onRun"
          @edit="startEdit"
          @remove="onRemove"
        />
      </ul>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { ApiError } from '@superedu/sdk';
import { AppButton, AppPage } from '@superedu/ui';
import { scheduleApi } from './api.ts';
import type { ScheduleDraft, ScheduleJob } from './types.ts';
import { fromLocalInput } from './triggerLabel.ts';
import ScheduleForm from './components/ScheduleForm.vue';
import ScheduleCard from './components/ScheduleCard.vue';

const jobs = ref<ScheduleJob[]>([]);
const loading = ref(false);
const busy = ref(false);
const message = ref('');
const messageBad = ref(false);
const formOpen = ref(false);
const editing = ref<ScheduleJob | null>(null);

function note(text: string, bad = false): void {
  message.value = text;
  messageBad.value = bad;
}

function errMsg(err: unknown, fallback: string): string {
  if (err instanceof ApiError) return err.message || fallback;
  return err instanceof Error ? err.message : fallback;
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    jobs.value = await scheduleApi.list();
    note('');
  } catch (err) {
    note('读取定时任务失败：' + errMsg(err, '请确认后端服务在运行'), true);
  } finally {
    loading.value = false;
  }
}

function startCreate(): void {
  editing.value = null;
  formOpen.value = true;
}

function startEdit(job: ScheduleJob): void {
  editing.value = job;
  formOpen.value = true;
}

function closeForm(): void {
  formOpen.value = false;
  editing.value = null;
}

async function onSubmit(draft: ScheduleDraft): Promise<void> {
  busy.value = true;
  try {
    if (editing.value) {
      await scheduleApi.update(editing.value.id, draft);
      note('已保存修改');
    } else {
      await scheduleApi.create(draft);
      note('已创建定时任务，到点会自动执行');
    }
    closeForm();
    await load();
  } catch (err) {
    note(errMsg(err, '操作失败'), true);
  } finally {
    busy.value = false;
  }
}

async function onToggle(job: ScheduleJob): Promise<void> {
  busy.value = true;
  try {
    await scheduleApi.setEnabled(job.id, !job.enabled);
    note(job.enabled ? '已停用' : '已启用');
    await load();
  } catch (err) {
    note(errMsg(err, '操作失败'), true);
  } finally {
    busy.value = false;
  }
}

async function onRun(job: ScheduleJob): Promise<void> {
  busy.value = true;
  try {
    const taskId = await scheduleApi.runNow(job.id);
    note('已开始执行，任务号 ' + taskId);
    await load();
  } catch (err) {
    note(errMsg(err, '执行失败'), true);
  } finally {
    busy.value = false;
  }
}

async function onRemove(job: ScheduleJob): Promise<void> {
  if (!window.confirm('删除定时任务「' + job.name + '」？删除后不可恢复。')) return;
  busy.value = true;
  try {
    await scheduleApi.remove(job.id);
    note('已删除');
    await load();
  } catch (err) {
    note(errMsg(err, '删除失败'), true);
  } finally {
    busy.value = false;
  }
}

// once 表单里传 ISO；这里仅确保空串不误传
void fromLocalInput;

onMounted(load);
</script>

<style scoped>
.sch { display: flex; flex-direction: column; gap: var(--space-4); }
.sch__bar { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.sch__msg { font-size: var(--font-size-sm); color: var(--color-text-secondary); margin: 0; }
.sch__msg--bad { color: var(--color-danger); }
.sch__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-3); }
</style>
