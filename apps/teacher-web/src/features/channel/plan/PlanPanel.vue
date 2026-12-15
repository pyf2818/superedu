<template>
  <section class="pl-panel">
    <header class="pl-head">
      <div>
        <h3>整份计划授权</h3>
        <p class="pl-sub">一次批准覆盖全部步骤（最多 20 步 / 60 秒），仍需按序执行并逐项核对窗口</p>
      </div>
      <AppTag :tone="tone">{{ statusText }}</AppTag>
    </header>

    <label class="pl-field">
      操作目标
      <input v-model="goal" type="text" maxlength="120" placeholder="如：把报名表填好后提交到平台" />
    </label>

    <div class="pl-steps">
      <div v-for="(row, i) in rows" :key="i" class="pl-row">
        <span class="pl-no">{{ i + 1 }}</span>
        <select v-model="row.kind" aria-label="动作类型">
          <option v-for="k in KINDS" :key="k.value" :value="k.value">{{ k.label }}</option>
        </select>
        <input v-if="row.kind === 'type'" v-model="row.text" type="text" placeholder="要键入的文字" />
        <input v-else-if="row.kind === 'key'" v-model="row.key" type="text" placeholder="enter / tab / esc" />
        <input v-else-if="row.kind === 'wheel'" v-model.number="row.amount" type="number" placeholder="滚动量" />
        <template v-else>
          <input v-model.number="row.x" type="number" placeholder="x" aria-label="x 坐标" />
          <input v-model.number="row.y" type="number" placeholder="y" aria-label="y 坐标" />
        </template>
        <button type="button" class="pl-del" :disabled="busy || rows.length <= 1" @click="rows.splice(i, 1)">×</button>
      </div>
    </div>

    <div class="pl-actions">
      <button type="button" class="pl-add" :disabled="busy || rows.length >= 20" @click="addRow">+ 添加步骤</button>
      <AppButton v-if="!grant" variant="primary" size="sm" :disabled="busy" @click="authorize">批准整份计划</AppButton>
      <AppButton v-else variant="outline" size="sm" :disabled="busy" @click="cancel">取消剩余步骤</AppButton>
    </div>

    <article v-if="grant" class="pl-card">
      <div class="pl-row-line"><span>授权编号</span><b class="pl-mono">{{ grant.id }}</b></div>
      <div class="pl-row-line"><span>整份指纹</span><b class="pl-mono">{{ grant.fingerprint.slice(0, 16) }}…</b></div>
      <div class="pl-row-line"><span>执行进度</span><b>{{ grant.cursor }} / {{ grant.steps.length }}</b></div>
      <div class="pl-row-line"><span>剩余时间</span><b>{{ remainText }}</b></div>
      <p v-if="grant.reason" class="pl-reason">{{ grant.reason }}</p>
      <div class="pl-step-list">
        <div v-for="step in grant.steps" :key="step.id" class="pl-step" :class="stepState(step.id)">
          <span class="pl-step-id">{{ step.id }}</span>
          <span class="pl-step-title">{{ step.title }}</span>
          <button
            type="button" class="pl-run" :disabled="busy || grant.status !== 'running' && grant.status !== 'pending' || grant.cursor !== grant.steps.indexOf(step) || step.id === grant.usedStepIds.find((u) => u === step.id)"
            @click="runStep(step.id)"
          >执行</button>
        </div>
      </div>
      <p v-if="notice" class="pl-notice" :class="{ 'is-bad': bad }">{{ notice }}</p>
    </article>
  </section>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue';
import { AppButton, AppTag } from '@superedu/ui';
import type { ComputerInputAction, ComputerInputKind, ComputerPlanGrant } from '@superedu/sdk';
import { authorizeComputerPlan, cancelComputerPlan, runComputerPlanStep } from '../computer-api.ts';

const props = defineProps<{ foreground: string; hwnd?: number; busy: boolean }>();
const emit = defineEmits<{ busy: [value: boolean] }>();

const KINDS: Array<{ value: ComputerInputKind; label: string }> = [
  { value: 'move', label: '移动' }, { value: 'click', label: '点击' }, { value: 'type', label: '键入' },
  { value: 'key', label: '单键' }, { value: 'wheel', label: '滚轮' },
];

interface Row { kind: ComputerInputKind; x: number; y: number; text: string; key: string; amount: number; button: 'left' | 'right' }
const row = (): Row => ({ kind: 'click', x: 0, y: 0, text: '', key: '', amount: 0, button: 'left' });
const goal = ref('');
const rows = ref<Row[]>([row()]);
const grant = ref<ComputerPlanGrant | null>(null);
const notice = ref('');
const bad = ref(false);
const now = ref(Date.now());
const timer = setInterval(() => { now.value = Date.now(); }, 1000);
onUnmounted(() => clearInterval(timer));

const statusText = computed(() => ({
  pending: '待执行', running: '执行中', done: '已完成', failed: '已熔断', cancelled: '已取消', expired: '已过期',
}[grant.value?.status ?? 'pending']));
const tone = computed(() => grant.value?.status === 'failed' ? 'danger' : grant.value?.status === 'done' ? 'success' : 'neutral');
const remainText = computed(() => (grant.value ? Math.max(0, Math.ceil((grant.value.expiresAt - now.value) / 1000)) + ' 秒' : '—'));

function addRow(): void { rows.value.push(row()); }
function stepState(id: string): string {
  if (grant.value?.usedStepIds.includes(id)) return 'is-done';
  return grant.value?.cursor === grant.value?.steps.findIndex((s) => s.id === id) ? 'is-next' : '';
}
function buildAction(r: Row): ComputerInputAction {
  if (r.kind === 'type') return { kind: 'type', text: r.text };
  if (r.kind === 'key') return { kind: 'key', key: r.key.trim() };
  if (r.kind === 'wheel') return { kind: 'wheel', amount: r.amount };
  if (r.kind === 'click') return { kind: 'click', x: r.x, y: r.y, button: r.button };
  return { kind: 'move', x: r.x, y: r.y };
}

async function authorize(): Promise<void> {
  emit('busy', true);
  bad.value = false;
  notice.value = '';
  try {
    const out = await authorizeComputerPlan({
      goal: goal.value.trim(),
      steps: rows.value.map((r, i) => ({ title: '步骤 ' + (i + 1), action: buildAction(r), expectTitle: props.foreground })),
      expectTitle: props.foreground,
      ...(props.hwnd ? { expectHwnd: props.hwnd } : {}),
    });
    grant.value = out.grant;
    notice.value = out.confirmHint;
  } catch (err) {
    bad.value = true;
    notice.value = '授权被拒：' + (err instanceof Error ? err.message : String(err));
  } finally {
    emit('busy', false);
  }
}

async function runStep(stepId: string): Promise<void> {
  const g = grant.value;
  if (!g) return;
  emit('busy', true);
  try {
    const out = await runComputerPlanStep(g.id, stepId, g.fingerprint);
    grant.value = out.grant ?? g;
    bad.value = !out.ok;
    notice.value = out.message;
  } catch (err) {
    bad.value = true;
    notice.value = '执行失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    emit('busy', false);
  }
}

async function cancel(): Promise<void> {
  const g = grant.value;
  if (!g) return;
  emit('busy', true);
  try {
    const out = await cancelComputerPlan(g.id);
    grant.value = out.grant ?? g;
    bad.value = !out.ok;
    notice.value = out.message;
  } catch (err) {
    bad.value = true;
    notice.value = '取消失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    emit('busy', false);
  }
}
</script>

<style scoped>
.pl-panel { border: 1px solid var(--color-border, #e3e6ea); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.pl-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
.pl-head h3 { margin: 0; font-size: 13px; }
.pl-sub { margin: 4px 0 0; font-size: 11px; color: var(--color-text-tertiary, #6b7280); }
.pl-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.pl-field input, .pl-row input, .pl-row select { border: 1px solid var(--color-border, #e3e6ea); border-radius: 8px; padding: 5px 7px; font-size: 12px; background: var(--color-surface, #fff); color: var(--color-text-primary, #1f2430); min-width: 0; }
.pl-steps { display: flex; flex-direction: column; gap: 6px; }
.pl-row { display: flex; gap: 6px; align-items: center; }
.pl-row input { flex: 1; width: 60px; }
.pl-no { width: 18px; flex: none; font-size: 11px; color: var(--color-text-tertiary, #6b7280); }
.pl-del { border: 1px solid var(--color-border, #e3e6ea); background: transparent; border-radius: 6px; cursor: pointer; padding: 2px 7px; }
.pl-actions { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.pl-add { border: 1px dashed var(--color-border, #e3e6ea); background: transparent; border-radius: 8px; padding: 5px 8px; font-size: 12px; cursor: pointer; color: var(--color-text-secondary, #4a5260); }
.pl-card { border: 1px solid var(--color-border, #e3e6ea); border-radius: 10px; padding: 10px; display: flex; flex-direction: column; gap: 6px; }
.pl-row-line { display: flex; justify-content: space-between; font-size: 11px; }
.pl-row-line span { color: var(--color-text-tertiary, #6b7280); }
.pl-mono { font-family: var(--font-mono, ui-monospace, monospace); font-size: 10px; word-break: break-all; }
.pl-reason, .pl-notice { margin: 0; font-size: 11px; color: var(--color-warning, #b54708); }
.pl-notice.is-bad { color: var(--color-danger, #b42318); }
.pl-step-list { display: flex; flex-direction: column; gap: 4px; }
.pl-step { display: flex; align-items: center; gap: 6px; font-size: 11px; padding: 4px 6px; border-radius: 6px; background: var(--color-surface-muted, #f6f7f9); }
.pl-step.is-next { outline: 1px solid var(--color-primary, #2f6feb); }
.pl-step.is-done { opacity: 0.6; }
.pl-step-id { font-family: var(--font-mono, ui-monospace, monospace); flex: none; }
.pl-step-title { flex: 1; word-break: break-all; }
.pl-run { border: 1px solid var(--color-primary, #2f6feb); background: transparent; color: var(--color-primary, #2f6feb); border-radius: 6px; font-size: 11px; cursor: pointer; }
.pl-run:disabled { opacity: 0.45; cursor: not-allowed; }
</style>
