<!-- 定时任务新建/编辑表单：日期时间用原生控件，不引第三方日期库 -->
<template>
  <form class="sch__form" @submit.prevent="submit">
    <p class="sch__formTitle">{{ editing ? '编辑定时任务' : '新建定时任务' }}</p>
    <div class="sch__grid">
      <label class="sch__field">
        <span class="sch__label">任务名称</span>
        <input v-model="draft.name" class="sch__input" maxlength="60" placeholder="如：每周一生成教学周报" />
      </label>
      <label class="sch__field">
        <span class="sch__label">平台场景</span>
        <select v-model="draft.platform" class="sch__input">
          <option v-for="opt in PLATFORMS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
        </select>
      </label>
      <label class="sch__field">
        <span class="sch__label">触发方式</span>
        <select v-model="draft.kind" class="sch__input">
          <option v-for="opt in KIND_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
        </select>
      </label>
      <label v-if="draft.kind === 'once'" class="sch__field">
        <span class="sch__label">执行时间</span>
        <input v-model="draft.scheduledAt" class="sch__input" type="datetime-local" />
      </label>
      <label v-if="draft.kind === 'daily' || draft.kind === 'weekly'" class="sch__field">
        <span class="sch__label">执行时刻</span>
        <input v-model="draft.time" class="sch__input" type="time" />
      </label>
    </div>
    <div v-if="draft.kind === 'weekly'" class="sch__field">
      <span class="sch__label">重复日（1=周一 … 7=周日）</span>
      <div class="sch__days">
        <label v-for="opt in WEEKDAY_OPTIONS" :key="opt.value" class="sch__day">
          <input v-model="draft.weekdays" type="checkbox" :value="opt.value" />{{ opt.label }}
        </label>
      </div>
    </div>
    <label v-if="draft.kind === 'cron'" class="sch__field">
      <span class="sch__label">cron 表达式（分 时 日 月 周，如 30 8 * * 1-5）</span>
      <input v-model="draft.cron" class="sch__input" placeholder="30 8 * * 1-5" />
    </label>
    <label class="sch__field">
      <span class="sch__label">任务内容（提示词，到点交给 Agent 执行）</span>
      <textarea v-model="draft.prompt" class="sch__input sch__input--area" rows="3" maxlength="2000"
        placeholder="写清楚到点要做什么，例如：汇总本周知识库新增文档，生成一份周报。" />
    </label>
    <p v-if="error" class="sch__msg sch__msg--bad">{{ error }}</p>
    <div class="sch__actions">
      <button type="submit" class="sch__btn sch__btn--primary" :disabled="busy">{{ editing ? '保存' : '创建' }}</button>
      <button type="button" class="sch__btn" :disabled="busy" @click="$emit('cancel')">取消</button>
    </div>
  </form>
</template>

<script setup lang="ts">
import { reactive, ref, watch } from 'vue';
import type { ScheduleDraft, ScheduleJob } from '../types.ts';
import { fromLocalInput, WEEKDAY_OPTIONS } from '../triggerLabel.ts';

const props = defineProps<{ editing: ScheduleJob | null; busy: boolean }>();
const emit = defineEmits<{ submit: [draft: ScheduleDraft]; cancel: [] }>();

const PLATFORMS = [
  { value: 'teaching', label: '教学' },
  { value: 'office', label: '办公' },
  { value: 'competition', label: '比赛' },
  { value: 'study', label: '助学' },
  { value: 'general', label: '通用' }
];
const KIND_OPTIONS = [
  { value: 'once', label: '指定时间 · 一次' },
  { value: 'daily', label: '每天 · 固定时刻' },
  { value: 'weekly', label: '每周 · 指定星期与时刻' },
  { value: 'cron', label: 'cron 表达式（高级）' }
];

const empty = (): ScheduleDraft => ({
  name: '',
  prompt: '',
  platform: 'teaching',
  kind: 'once',
  scheduledAt: '',
  time: '',
  weekdays: [],
  cron: ''
});
const draft = reactive<ScheduleDraft>(empty());
const error = ref('');

watch(
  () => props.editing,
  (job) => {
    error.value = '';
    if (!job) {
      Object.assign(draft, empty());
      return;
    }
    draft.name = job.name;
    draft.prompt = job.prompt;
    draft.platform = job.platform;
    draft.kind = job.kind;
    draft.scheduledAt = job.kind === 'once' ? toLocal(job.scheduledAt) : '';
    draft.time = job.time ?? '';
    draft.weekdays = (job.weekdays ?? []).slice();
    draft.cron = job.cron ?? '';
  },
  { immediate: true }
);

function toLocal(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number): string => (n < 10 ? '0' + n : String(n));
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    'T' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

function submit(): void {
  error.value = '';
  if (!draft.name.trim()) { error.value = '请填写任务名称'; return; }
  if (!draft.prompt.trim()) { error.value = '请填写任务内容'; return; }
  if (draft.kind === 'once' && !fromLocalInput(draft.scheduledAt)) {
    error.value = '请选择有效的执行时间';
    return;
  }
  if ((draft.kind === 'daily' || draft.kind === 'weekly') && !draft.time) {
    error.value = '请选择执行时刻';
    return;
  }
  if (draft.kind === 'weekly' && draft.weekdays.length === 0) {
    error.value = '每周重复至少选一天';
    return;
  }
  if (draft.kind === 'cron' && !draft.cron.trim()) {
    error.value = '请填写 cron 表达式';
    return;
  }
  emit('submit', {
    name: draft.name.trim(),
    prompt: draft.prompt.trim(),
    platform: draft.platform,
    kind: draft.kind,
    scheduledAt: draft.kind === 'once' ? fromLocalInput(draft.scheduledAt) ?? '' : '',
    time: draft.kind === 'daily' || draft.kind === 'weekly' ? draft.time : '',
    weekdays: draft.kind === 'weekly' ? draft.weekdays.slice().sort((a, b) => a - b) : [],
    cron: draft.kind === 'cron' ? draft.cron.trim() : ''
  });
}
</script>

<style scoped>
.sch__form { display: flex; flex-direction: column; gap: var(--space-3); padding: var(--space-4);
  border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-bg-elevated); }
.sch__formTitle { margin: 0; font-weight: 600; }
.sch__grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: var(--space-3); }
.sch__field { display: flex; flex-direction: column; gap: var(--space-1); }
.sch__label { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.sch__input { height: 34px; padding: 0 var(--space-2); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-bg); color: var(--color-text-primary); font-size: var(--font-size-sm); }
.sch__input:focus { outline: none; border-color: var(--color-primary); box-shadow: var(--shadow-focus); }
.sch__input--area { height: auto; padding: var(--space-2); resize: vertical; line-height: 1.7; }
.sch__days { display: flex; gap: var(--space-3); flex-wrap: wrap; }
.sch__day { display: inline-flex; align-items: center; gap: 4px; font-size: var(--font-size-sm); cursor: pointer; }
.sch__msg { font-size: var(--font-size-sm); color: var(--color-text-secondary); margin: 0; }
.sch__msg--bad { color: var(--color-danger); }
.sch__actions { display: flex; gap: var(--space-2); }
.sch__btn { height: 32px; padding: 0 var(--space-4); border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  background: var(--color-bg); color: var(--color-text-secondary); font-size: var(--font-size-sm); cursor: pointer; }
.sch__btn:hover { border-color: var(--color-primary); color: var(--color-primary); }
.sch__btn:disabled { opacity: .5; cursor: not-allowed; }
.sch__btn--primary { background: var(--color-primary); border-color: var(--color-primary); color: #fff; }
.sch__btn--primary:hover { opacity: .9; color: #fff; }
@media (max-width: 1080px) {
  .sch__grid { grid-template-columns: 1fr; }
}
</style>
