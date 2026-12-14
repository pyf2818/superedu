<!--
  教学 Agent：一屏对话，没有仪表盘。
  空态是「你好，我是教学 Agent」+ 四条起手式；有任务后中间是对话流（工具调用一行、结果挂 ⎿、产物内联），
  输入框始终在底部，产物与证据默认收在右侧抽屉里，不主动占位。
-->
<template>
  <AgentChat
    title="教学 Agent"
    subtitle="备课 · 教案与单文件课件"
    initial="教"
    :centered="!started"
    :follow="task.state.events.length"
    :drawer-available="task.state.artifacts.length > 0"
    v-model:drawer-open="drawerOpen"
    drawer-title="本次产出"
    drawer-width="clamp(320px, 32%, 520px)"
  >
    <template #actions>
      <AppTag v-if="started" :tone="statusTone">{{ statusLabel }}</AppTag>
      <AppButton v-if="active" size="sm" variant="ghost" @click="task.cancel()">停止</AppButton>
      <AppButton v-if="started" size="sm" variant="ghost" @click="newChat">新对话</AppButton>
    </template>

    <AgentStage
      v-if="!started"
      name="教学 Agent"
      initial="教"
      :tagline="TAGLINE"
      :suggestions="SUGGESTIONS"
      @pick="fill"
    />

    <template v-else>
      <AgentThread :input="thread" @preview="preview" @download="download" />
      <AgentApprovalCard v-if="task.state.approval" :approval="task.state.approval" @decide="task.decide" />
      <p v-if="runline" class="runline"><span class="runline__dot" />{{ runline }}</p>
      <!-- 窄屏没有右侧产出板：卡片直接跟在对话后面，点开同样是全屏预览 -->
      <ArtifactGallery class="wall--narrow" :artifacts="task.state.artifacts" @open="openPreview" />
    </template>

    <PreviewOverlay v-if="previewing" :artifact="previewing" @close="previewing = null" />

    <template #composer>
      <AgentComposer
        ref="composer"
        :model="modelLabel"
        :workspace="workspace"
        :sandbox="sandbox"
        :busy="active"
        :placeholder="PLACEHOLDER"
        options-label="检索范围"
        @submit="onSubmit"
        @update:sandbox="sandbox = $event"
        :catalog="capabilities"
        :catalog-error="capabilityError"
      >
        <template #options><KbPicker v-model="kbBaseIds" :bases="bases" /></template>
      </AgentComposer>
    </template>

    <template #drawer>
      <div class="drawer">
        <VisualStage :artifacts="task.state.artifacts" :busy="active" @ask="fill" />
        <ArtifactGallery compact :artifacts="task.state.artifacts" @open="openPreview" />
        <ArtifactPanel :artifacts="task.state.artifacts" />
        <section v-if="task.state.citations.length" class="cites">
          <h3 class="cites__title">证据来源</h3>
          <ol class="cites__list">
            <li v-for="(item, index) in task.state.citations" :key="index">{{ item.docTitle }}</li>
          </ol>
        </section>
      </div>
    </template>
  </AgentChat>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import {
  AgentApprovalCard, AgentChat, AgentComposer, AgentStage, AgentThread, AppButton, AppTag,
  runningLabel, type StageSuggestion, type TranscriptInput,
  useCapabilityCatalog,
} from '@superedu/ui';
import type { ArtifactRef } from '@superedu/sdk';
import { artifactUrl, fetchHealth, fetchKbBases, fetchWorkspace, type KbBase, fetchCapabilities } from '../../app/api-client.ts';

/** 每个 Agent 的内核相同：工具、通道、分级都来自这份目录 */
const { catalog: capabilities, error: capabilityError } = useCapabilityCatalog(() => fetchCapabilities('teaching'));
import { useAgentTask } from '../../shared/useAgentTask.ts';
import ArtifactPanel from './components/ArtifactPanel.vue';
import ArtifactGallery from './components/gallery/ArtifactGallery.vue';
import PreviewOverlay from './components/gallery/PreviewOverlay.vue';
import KbPicker from './components/KbPicker.vue';
import VisualStage from './components/VisualStage.vue';

const TAGLINE = '说清课程与课题：我先检索知识库取证，再写教案、生成可运行的单文件课件，并逐项自检后才交付。';
const PLACEHOLDER = '例如：为《Python 程序设计基础》设计一节「函数定义与调用」的教案，并生成配套课件';

const SUGGESTIONS: StageSuggestion[] = [
  { label: '按 BOPPPS 设计一节新课教案', prompt: '为《Python 程序设计基础》设计一节「函数定义与调用」的教案，按 BOPPPS 结构写，并标注评价点', icon: 'book' },
  { label: '把这章知识点做成可交互课件', prompt: '把「函数的定义与调用」这一节做成可翻页、可交互的单文件 HTML 课件', icon: 'monitor' },
  { label: '给这节课配一份课堂练习', prompt: '为「函数定义与调用」这一节出一份课堂练习，含基础题与一道变式题，并给出答案要点', icon: 'clipboard' },
  { label: '核对教案与课件是否一致', prompt: '检查刚才生成的教案与课件，目标、活动、评价是否逐项对得上，列出不一致的地方', icon: 'shield' },
];

const route = useRoute();
const task = useAgentTask();
const bases = ref<KbBase[]>([]);
const kbBaseIds = ref<string[]>([]);
const workspace = ref('');
const modelLabel = ref('');
const sandbox = ref<'read-only' | 'workspace-write'>('workspace-write');
const lastPrompt = ref('');
const drawerOpen = ref(false);
const previewing = ref<ArtifactRef | null>(null);
const composer = ref<{ fill: (text: string) => void } | null>(null);

/** 缩略图点开 = 在本页全屏看，不再跳新标签页：教学的「看效果」就在这一步 */
function openPreview(artifact: ArtifactRef): void {
  previewing.value = artifact;
}

/** 第一份产物落地时，宽屏自动摊开右侧产出板；窄屏保持收起，卡片跟在对话后面 */
watch(() => task.state.artifacts.length, (count, prev) => {
  if (count > 0 && prev === 0 && window.innerWidth >= 1120) drawerOpen.value = true;
});

const initialPrompt = computed(() => (typeof route.query.prompt === 'string' ? route.query.prompt : ''));
const started = computed(() => Boolean(task.state.taskId));
const active = computed(() => task.state.busy || task.state.status === 'running' || task.state.status === 'awaiting_approval');

const statusLabel = computed(() => {
  const map: Record<string, string> = {
    created: '待提交', running: '执行中', awaiting_approval: '等待确认', paused: '已暂停',
    completed: '已完成', failed: '失败', needs_revision: '待修订', cancelled: '已停止',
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

const thread = computed<TranscriptInput>(() => ({
  prompt: lastPrompt.value,
  output: task.state.output,
  summary: task.state.summary,
  events: task.state.events,
  plan: task.state.plan,
  artifacts: task.state.artifacts,
  citations: task.state.citations,
  status: task.state.status,
  error: task.state.error,
  busy: active.value,
  stage: stageText.value,
}));

/** 当前正在做什么：取最近一条 thinking.hint，比一直转圈有用 */
const stageText = computed(() => {
  const hints = task.state.events.filter((event) => event.type === 'thinking.hint');
  const last = hints[hints.length - 1];
  return last && last.type === 'thinking.hint' ? last.stage : '';
});
const runline = computed(() => (active.value ? runningLabel(thread.value) : ''));

function fill(text: string): void {
  composer.value?.fill(text);
}

function onSubmit(payload: { prompt: string; sandbox: 'read-only' | 'workspace-write' }): void {
  sandbox.value = payload.sandbox;
  lastPrompt.value = payload.prompt;
  void task.start({
    platform: 'teaching',
    prompt: payload.prompt,
    kbBaseIds: kbBaseIds.value,
    sandbox: payload.sandbox,
  });
}

function newChat(): void {
  task.reset();
  lastPrompt.value = '';
  drawerOpen.value = false;
}

function preview(artifact: ArtifactRef): void {
  if (!artifact.fileName) return;
  window.open(artifactUrl(artifact.fileName), '_blank', 'noopener');
}

function download(artifact: ArtifactRef): void {
  if (!artifact.fileName) return;
  const link = document.createElement('a');
  link.href = artifactUrl(artifact.fileName);
  link.download = artifact.fileName;
  link.click();
}

onMounted(async () => {
  if (initialPrompt.value) composer.value?.fill(initialPrompt.value);
  try {
    const res = await fetchKbBases();
    bases.value = res.items;
  } catch {
    bases.value = [];
  }
  try {
    const info = await fetchWorkspace();
    workspace.value = info.workspace;
  } catch {
    workspace.value = '';
  }
  try {
    const health = await fetchHealth();
    modelLabel.value = health.model;
  } catch {
    modelLabel.value = '';
  }
});

onBeforeUnmount(() => task.dispose());
</script>

<style scoped>
.runline { display: flex; align-items: center; gap: 8px; max-width: 760px; margin: 0 auto; padding: 6px 0 2px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.runline__dot { width: 6px; height: 6px; border-radius: 50%; background: var(--color-accent); animation: pulse 1.1s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .3; } }
.cites { margin-top: var(--space-4); }
.cites__title { margin: 0 0 6px; font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.cites__list { margin: 0; padding-left: 18px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); line-height: 1.7; }

/* 宽屏时产出板常驻右栏，对话里的卡片隐藏，避免同一批产物出现两次 */
@media (min-width: 1120px) {
  .wall--narrow { display: none; }
}

/* 右栏自己滚：抽屉容器是 overflow:hidden，内容多时不能把面板顶破 */
.drawer { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
</style>