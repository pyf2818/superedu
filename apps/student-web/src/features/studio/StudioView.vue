<!--
  AI 助学 Studio：学生端唯一的学习入口。
  原来拆成「提问 / 学习对话 / 可视化讲解 / 练习错题」四个孤立页面，问完就得跳页重来；
  这里收成一条连续对话流：答疑 → 做成动画 → 资料剖析 → 变式自测都在同一屏里接着说。
-->
<template>
  <AgentChat
    title="AI 助学 Studio"
    subtitle="一条对话流：答疑 · 动画 · 资料 · 自测"
    initial="学"
    :centered="!turns.length"
    :follow="follow"
    :hint="turns.length ? '' : '仅检索全校/已选课程公开库与本人上传资料；遇到作业题会引导思路，不代写成品'"
    :drawer-available="drawerAvailable"
    v-model:drawer-open="drawerOpen"
    drawer-title="动画、产物与依据"
  >
    <template #actions>
      <AppTag v-if="turns.length" :tone="tone">{{ statusLabel }}</AppTag>
      <AppButton v-if="busy" size="sm" variant="ghost" @click="stop">停止</AppButton>
      <AppButton v-else-if="turns.length" size="sm" variant="ghost" @click="reset">新对话</AppButton>
    </template>

    <template v-if="!turns.length">
      <AgentStage name="AI 助学导师" initial="学" :tagline="current.tagline" :suggestions="current.suggestions" @pick="fill">
        <template #modes>
          <div class="modes" role="tablist">
            <button
              v-for="m in STUDIO_MODES"
              :key="m.key"
              type="button"
              class="mode"
              :class="{ 'is-on': mode === m.key }"
              @click="mode = m.key"
            >
              <AppIcon :name="m.icon" :size="13" />
              <span>{{ m.label }}</span>
            </button>
          </div>
        </template>
      </AgentStage>

      <section v-if="courses.length" class="courses">
        <p class="courses__head">教师已公开课程（点击直入助学）</p>
        <div class="courses__grid">
          <button v-for="c in courses" :key="c.id" type="button" class="course" @click="enterCourse(c)">
            <strong>{{ c.name }}</strong>
            <small>{{ c.teacherName }} · {{ c.semester }}</small>
          </button>
        </div>
      </section>
    </template>

    <template v-else>
      <template v-for="row in rows" :key="row.turn.id">
        <AgentThread :input="row.input" @preview="preview" @download="download" />
        <AgentApprovalCard
          v-if="row.turn.task.state.approval"
          :approval="row.turn.task.state.approval"
          @decide="row.turn.task.decide($event)"
        />
      </template>
      <p v-if="runline" class="runline"><span class="runline__dot" />{{ runline }}</p>
    </template>

    <template #composer>
      <AgentComposer
        ref="composer"
        :model="modelLabel"
        workspace="课程公开库 · 个人私有资料"
        :sandbox="sandbox"
        :busy="busy"
        :placeholder="current.placeholder"
        :catalog="capabilities"
        :catalog-error="capabilityError"
        @submit="onSubmit"
        @update:sandbox="sandbox = $event"
      />
    </template>

    <template #drawer>
      <StudioAside
        :artifacts="allArtifacts"
        :citations="lastCitations"
        :preview-url="previewUrl"
        :busy="busy"
        @preview="openPreview"
        @close-preview="previewUrl = ''"
        @pick="fill"
      />
    </template>
  </AgentChat>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import {
  AgentApprovalCard, AgentChat, AgentComposer, AgentStage, AgentThread,
  AppButton, AppIcon, AppTag, runningLabel, useCapabilityCatalog,
} from '@superedu/ui';
import { api, type ArtifactRef, type CourseEntity } from '@superedu/sdk';
import { artifactUrl, fetchCapabilities } from '../../app/api-client.ts';
import StudioAside from './StudioAside.vue';
import { STUDIO_MODES, type StudioMode } from './modes.ts';
import { useStudioTurns } from './useStudioTurns.ts';

const route = useRoute();
const { turns, ask, reset: resetTurns, dispose, inputOf } = useStudioTurns();
const { catalog: capabilities, error: capabilityError } = useCapabilityCatalog(() => fetchCapabilities('study'));

const mode = ref<StudioMode['key']>('qa');
const sandbox = ref<'read-only' | 'workspace-write'>('workspace-write');
const composer = ref<InstanceType<typeof AgentComposer> | null>(null);
const previewUrl = ref('');
const drawerOpen = ref(false);
const courses = ref<CourseEntity[]>([]);
const modelLabel = ref('讲解模型');

const current = computed<StudioMode>(() => STUDIO_MODES.find((m) => m.key === mode.value) ?? STUDIO_MODES[0]!);
const rows = computed(() => turns.value.map((turn) => ({ turn, input: inputOf(turn) })));
const last = computed(() => turns.value[turns.value.length - 1]);
const busy = computed(() => turns.value.some((turn) => turn.task.active.value));
const follow = computed(() => (last.value ? last.value.task.state.events.length : 0) + turns.value.length);

/** 整段对话的产物：换话题追问时，上一轮做出来的动画不该从右栏消失 */
const allArtifacts = computed<ArtifactRef[]>(() => {
  const map = new Map<string, ArtifactRef>();
  for (const turn of turns.value) for (const item of turn.task.state.artifacts) map.set(item.id, item);
  return [...map.values()];
});
const lastCitations = computed(() => last.value?.task.state.citations ?? []);
const drawerAvailable = computed(() => Boolean(previewUrl.value) || allArtifacts.value.length > 0 || lastCitations.value.length > 0);

const statusLabel = computed(() => {
  const status = last.value?.task.state.status ?? 'created';
  const map: Record<string, string> = {
    created: '待提问', running: '讲解中', awaiting_approval: '等待确认', paused: '已暂停',
    completed: '已结束', failed: '失败', cancelled: '已停止',
  };
  return map[status] ?? status;
});
const tone = computed<'neutral' | 'primary' | 'success' | 'warning' | 'danger'>(() => {
  const status = last.value?.task.state.status;
  if (status === 'failed') return 'danger';
  if (status === 'running') return 'primary';
  if (status === 'awaiting_approval') return 'warning';
  if (status === 'completed') return 'success';
  return 'neutral';
});
const runline = computed(() => (busy.value && last.value ? runningLabel(inputOf(last.value)) : ''));

// 动画产物一出现就挂进右栏：学生点播放即可，不用再去翻产物列表
watch(() => last.value?.task.state.artifacts.length ?? 0, () => {
  const list = last.value?.task.state.artifacts ?? [];
  const picked = list.find((item) => item.type === 'animation' && item.fileName) ?? list.find((item) => item.fileName);
  if (picked?.fileName) openPreview(artifactUrl(picked.fileName));
});

function fill(prompt: string): void {
  composer.value?.fill(prompt);
}

function onSubmit(payload: { prompt: string; sandbox: 'read-only' | 'workspace-write'; reasoningEffort?: 'low' | 'medium' | 'high' }): void {
  ask({ platform: 'study', kbBaseIds: [], sandbox: payload.sandbox, reasoningEffort: payload.reasoningEffort }, payload.prompt);
}

function enterCourse(course: CourseEntity): void {
  ask(
    { platform: 'study', kbBaseIds: [], sandbox: sandbox.value },
    '请围绕课程《' + course.name + '》的公开资料，带我梳理核心知识点并出 1 道自测题',
  );
}

function preview(artifact: ArtifactRef): void {
  if (artifact.fileName) openPreview(artifactUrl(artifact.fileName));
}
function openPreview(url: string): void {
  previewUrl.value = url;
  drawerOpen.value = true;
}
function download(artifact: ArtifactRef): void {
  if (artifact.fileName) window.open(artifactUrl(artifact.fileName), '_blank', 'noopener');
}

function stop(): void {
  void last.value?.task.cancel();
}
function reset(): void {
  resetTurns();
  previewUrl.value = '';
  drawerOpen.value = false;
}

onMounted(async () => {
  try {
    const health = await api.get<{ modelState?: { ready: boolean; label: string } }>('/health');
    modelLabel.value = health.modelState?.ready ? health.modelState.label : '未配置模型';
    const data = await api.get<{ courses: CourseEntity[] }>('/curriculum');
    courses.value = data.courses.slice(0, 6);
  } catch { /* 后端没起就留空态，不要弹一屏报错 */ }
});

// 从首页/课堂带问题进来：学生已经表达过意图了，直接开讲
const initial = typeof route.query.prompt === 'string' ? route.query.prompt : '';
if (initial) ask({ platform: 'study', kbBaseIds: [], sandbox: sandbox.value }, initial);

onBeforeUnmount(dispose);
</script>

<style scoped>
.modes { display: inline-flex; gap: 6px; padding: 4px; border-radius: var(--radius-full); border: 1px solid var(--color-border); background: var(--color-surface); }
.mode {
  display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 12px;
  border: 0; border-radius: var(--radius-full); background: transparent; color: var(--color-text-secondary);
  font-size: var(--font-size-xs); cursor: pointer;
}
.mode.is-on { background: var(--color-primary-soft); color: var(--color-primary); font-weight: var(--font-weight-medium); }
.courses { width: 100%; max-width: 760px; margin: var(--space-4) auto 0; }
.courses__head { margin: 0 0 8px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); text-align: center; }
.courses__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 8px; }
.course {
  display: grid; gap: 3px; padding: 10px 12px; border-radius: var(--radius-md);
  border: 1px solid var(--color-glass-border); background: var(--color-glass-surface); text-align: left; cursor: pointer;
}
.course:hover { border-color: var(--color-primary); }
.course strong { font-size: var(--font-size-xs); color: var(--color-text-primary); }
.course small { font-size: 11px; color: var(--color-text-tertiary); }
.runline { display: flex; align-items: center; gap: 6px; margin: var(--space-3) 0 0; padding-left: 18px;
  font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.runline__dot { width: 6px; height: 6px; border-radius: 50%; background: var(--color-accent); animation: pulse 1.2s ease-in-out infinite; }
@keyframes pulse { 0%, 100% { opacity: .35; } 50% { opacity: 1; } }
</style>
