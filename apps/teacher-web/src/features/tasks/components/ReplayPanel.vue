<!-- 任务回放：按帧步进/自动播放，读的是落盘事件帧；读不到帧时如实显示来源说明，不假装有回放 -->
<template>
  <AppCard title="任务回放" :description="'按事件帧还原任务过程 · ' + frames.length + ' 帧'">
    <template #actions>
      <AppButton size="sm" variant="outline" :disabled="busy" @click="load">刷新</AppButton>
    </template>
    <p v-if="!taskId" class="hint">先在左侧选一条任务。</p>
    <template v-else>
      <p class="hint">{{ note }}</p>
      <p v-if="sourceLabel" class="hint">帧来源：{{ sourceLabel }}<template v-if="truncated"> · 帧数过多，仅保留最近部分</template></p>

      <div class="bar">
        <input v-model.number="cursor" class="slider" type="range" :min="0" :max="Math.max(0, frames.length - 1)" />
        <span class="hint">{{ frames.length ? cursor + 1 : 0 }} / {{ frames.length }}</span>
      </div>
      <div class="acts">
        <AppButton size="sm" variant="ghost" :disabled="!frames.length || cursor === 0" @click="cursor = Math.max(0, cursor - 1)">上一帧</AppButton>
        <AppButton size="sm" variant="ghost" :disabled="!frames.length || cursor >= frames.length - 1" @click="cursor = Math.min(frames.length - 1, cursor + 1)">下一帧</AppButton>
        <AppButton size="sm" variant="soft" :disabled="!frames.length" @click="togglePlay">{{ playing ? '暂停' : '自动播放' }}</AppButton>
        <span class="hint">{{ playing ? '每 400ms 一帧，仅回放已发生的帧（不触发任何工具调用）' : '回放只读，不会重新执行任务' }}</span>
      </div>

      <div v-if="current" class="frame">
        <header class="frame__head">
          <AppTag tone="primary">#{{ current.seq }}</AppTag>
          <span class="frame__type">{{ current.event.type }}</span>
          <span class="hint">{{ current.at ? new Date(current.at).toLocaleTimeString() : '落盘日志未记录时间' }}</span>
        </header>
        <p class="frame__line">{{ describe(current.event) }}</p>
        <details class="frame__raw">
          <summary>原始事件</summary>
          <pre>{{ JSON.stringify(current.event, null, 2) }}</pre>
        </details>
      </div>

      <div v-if="tokenTail" class="tokens">
        <h4 class="tokens__title">到当前帧为止的模型输出（尾部 300 字）</h4>
        <pre class="tokens__body">{{ tokenTail }}</pre>
      </div>
    </template>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { AppButton, AppCard, AppTag } from '@superedu/ui';
import { fetchTaskReplay, type AgentEvent } from '@superedu/sdk';

const props = defineProps<{ taskId: string; busy: boolean }>();

const frames = ref<{ seq: number; at: number; event: AgentEvent }[]>([]);
const cursor = ref(0);
const playing = ref(false);
const note = ref('');
const source = ref<'frames.jsonl' | 'memory' | 'none'>('none');
const truncated = ref(false);
let timer: ReturnType<typeof setInterval> | null = null;

const current = computed(() => frames.value[cursor.value]);
const sourceLabel = computed(() =>
  source.value === 'frames.jsonl' ? '落盘事件日志' : source.value === 'memory' ? '当前进程内存日志' : '');

const tokenTail = computed(() => {
  const text = frames.value.slice(0, cursor.value + 1)
    .map((f) => (f.event.type === 'token' ? f.event.delta : ''))
    .join('');
  return text ? text.slice(-300) : '';
});

async function load(): Promise<void> {
  if (!props.taskId) return;
  stopPlaying();
  try {
    const data = await fetchTaskReplay(props.taskId);
    frames.value = data.frames;
    source.value = data.source;
    note.value = data.note;
    truncated.value = data.truncated;
    cursor.value = Math.max(0, data.frames.length - 1);
  } catch (err) {
    frames.value = [];
    note.value = '读取回放失败：' + (err as Error).message;
  }
}

function describe(event: AgentEvent): string {
  switch (event.type) {
    case 'task.started': return '任务开始，plan 有 ' + event.plan.length + ' 步';
    case 'plan.updated': return '计划更新：' + event.steps.map((s) => s.status + ' ' + s.title).join(' / ');
    case 'thinking.hint': return '阶段提示：' + event.stage;
    case 'token': return '模型输出片段：' + event.delta.slice(0, 80);
    case 'tool.start': return '调用工具 ' + event.tool + '（风险 ' + event.riskLevel + '）· ' + event.argsPreview;
    case 'tool.end': return '工具 ' + event.tool + ' 返回 ' + event.status + ' · ' + event.resultDigest + ' · ' + event.latencyMs + 'ms';
    case 'approval.required': return '需要人工确认：' + event.action + '（' + event.level + '）· ' + event.preview;
    case 'artifact.created': return '产出产物 ' + event.artifact.fileName;
    case 'artifact.updated': return '更新产物 ' + event.artifact.fileName;
    case 'citation': return '检索证据 ' + event.sources.length + ' 条：' + event.sources.map((s) => s.docTitle).join('、');
    case 'budget.warning': return '预算告警：已用 ' + event.used + ' / 上限 ' + event.limit;
    case 'task.paused': return '任务暂停：' + (event.reason ?? '');
    case 'task.resumed': return '任务恢复：' + (event.reason ?? '');
    case 'task.completed': return '任务完成：' + event.summary + '（产物 ' + event.artifacts.length + ' 个）';
    case 'task.failed': return '任务失败：' + event.code + ' ' + event.message;
    case 'error': return '错误：' + event.code + ' ' + event.message;
    default: return '未识别的事件类型';
  }
}

function togglePlay(): void {
  if (playing.value) { stopPlaying(); return; }
  if (!frames.value.length) return;
  if (cursor.value >= frames.value.length - 1) cursor.value = 0;
  playing.value = true;
  timer = setInterval(() => {
    if (cursor.value >= frames.value.length - 1) { stopPlaying(); return; }
    cursor.value += 1;
  }, 400);
}

function stopPlaying(): void {
  playing.value = false;
  if (timer) { clearInterval(timer); timer = null; }
}

watch(() => props.taskId, () => { void load(); }, { immediate: true });
onBeforeUnmount(stopPlaying);
</script>

<style scoped>
.bar { display: flex; align-items: center; gap: var(--space-2); margin: var(--space-2) 0; }
.slider { flex: 1; min-width: 0; }
.acts { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; margin-bottom: var(--space-2); }
.frame { border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: var(--space-2); display: grid; gap: var(--space-1); }
.frame__head { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.frame__type { font-size: var(--font-size-xs); font-weight: var(--font-weight-semibold); }
.frame__line { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.frame__raw { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.frame__raw pre { margin: var(--space-2) 0 0; max-height: 200px; overflow: auto; background: var(--color-code-bg); padding: var(--space-2); border-radius: var(--radius-xs); }
.tokens { margin-top: var(--space-3); }
.tokens__title { font-size: var(--font-size-sm); margin-bottom: var(--space-1); }
.tokens__body { background: var(--color-code-bg); padding: var(--space-2); border-radius: var(--radius-xs); font-size: var(--font-size-xs); white-space: pre-wrap; max-height: 160px; overflow: auto; }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>