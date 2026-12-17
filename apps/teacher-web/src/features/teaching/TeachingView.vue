<!--
  教学 Agent：一屏对话，没有仪表盘。
  空态是「你好，我是教学 Agent」+ 四条起手式；有任务后中间是对话流（工具调用一行、结果挂 ⎿、产物内联），
  输入框始终在底部，产物与证据默认收在右侧抽屉里，不主动占位。
-->
<template>
  <AgentChat
    title="教学 Agent"
    @profile="openMind('teaching')"
    subtitle="备课 · 教案与单文件课件"
    initial="教"
    :centered="!started"
    :follow="task.state.events.length + task.state.output.length"
    :drawer-available="task.state.artifacts.length > 0 || task.state.citations.length > 0"
    v-model:drawer-open="drawerOpen"
    drawer-title="本次产出"
    :drawer-initial="420"
    drawer-storage-key="superedu:teaching-aside-width"
  >
    <template #actions>
      <AppTag v-if="started" :tone="statusTone">{{ statusLabel }}</AppTag>
      <AppButton v-if="active" size="sm" variant="ghost" @click="task.cancel()">停止</AppButton>
    </template>
    <!-- 错误条固定在正文顶部：提交失败、断线都在这里露出来，不随欢迎页/对话切换消失 -->
    <AgentErrorBar
      :message="task.state.error || task.state.streamError"
      :reconnectable="Boolean(task.state.streamError)"
      :busy="active"
      @reconnect="task.reconnect()"
    />
    <AgentStage
      v-if="!started"
      name="教学 Agent"
      initial="教"
      :tagline="TAGLINE"
      :suggestions="SUGGESTIONS"
      @pick="fill"
    />
    <template v-else>
      <AgentThread
        :busy="active" :input="thread" cite-opens-panel
        :actions="threadActions.actions"
        @preview="preview" @download="download" @citation="openCitation"
        @retry="threadActions.on.retry()" @save-material="threadActions.on['save-material']"
        @branch="threadActions.on.branch" @to-studio="threadActions.on['to-studio']"
      />
      <AgentApprovalCard v-if="task.state.approval" :approval="task.state.approval" @decide="task.decide" />
      <!-- 窄屏没有右侧产出板：卡片直接跟在对话后面，点开同样是全屏预览 -->
      <ArtifactGallery class="wall--narrow" :artifacts="task.state.artifacts" @open="openPreview" />
    </template>
    <PreviewOverlay v-if="previewing" :artifact="previewing" @close="previewing = null" />

    <template #composer>
      <AgentComposer
        agent-id="teaching"
        @open-builder="openBuilder('teaching', $event)"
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
        <section v-if="citations.length" class="cites">
          <h3 class="cites__title">证据来源</h3>
          <ol class="cites__list">
            <li v-for="(item, index) in citations" :key="index">
              <button type="button" class="cites__item" :class="{ 'cites__item--on': activeCitation?.docId === item.docId && activeCitation?.snippet === item.snippet }" @click="activeCitation = item">
                <span class="cites__no">[{{ index + 1 }}]</span>{{ item.docTitle }}
              </button>
              <p v-if="activeCitation?.docId === item.docId && activeCitation?.snippet === item.snippet" class="cites__snippet">{{ item.snippet }}</p>
            </li>
          </ol>
        </section>
      </div>
    </template>
  </AgentChat>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  AgentApprovalCard, AgentChat, AgentComposer, AgentErrorBar, AgentStage, AgentThread, AppButton, AppTag, dedupeCitations,
  type StageSuggestion, type TranscriptInput,
  useCapabilityCatalog, openBuilder, openMind,
} from '@superedu/ui';
import type { ArtifactRef, Citation } from '@superedu/sdk';
import { artifactUrl, fetchHealth, fetchKbBases, fetchWorkspace, type KbBase, fetchCapabilities } from '../../app/api-client.ts';

/** 每个 Agent 的内核相同：工具、通道、分级都来自这份目录 */
const { catalog: capabilities, error: capabilityError } = useCapabilityCatalog(() => fetchCapabilities('teaching'));
import { useAgentTask } from '../../shared/useAgentTask.ts';
import { useThreadActions } from '../../shared/thread-actions.ts';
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
const router = useRouter();
const task = useAgentTask();
const bases = ref<KbBase[]>([]);
const kbBaseIds = ref<string[]>([]);
const workspace = ref('');
const modelLabel = ref('');
const sandbox = ref<'read-only' | 'workspace-write'>('workspace-write');
const lastPrompt = ref('');
const drawerOpen = ref(false);
const previewing = ref<ArtifactRef | null>(null);
const activeCitation = ref<Citation | null>(null);
/** 同一篇文档命中多段只列一次 */
const citations = computed(() => dedupeCitations(task.state.citations));
const composer = ref<{ fill: (text: string) => void; clear: () => void } | null>(null);

/** 正文动作条：重试 / 存素材 / 分支 / 送进创作台，三页共用一份实现 */
const threadActions = useThreadActions({
  push: (to) => router.push(to),
  promptOf: () => lastPrompt.value || (task.turns.value.at(-1)?.prompt ?? ''),
  retry: () => void task.start({ platform: 'teaching', prompt: lastPrompt.value, kbBaseIds: kbBaseIds.value, sandbox: sandbox.value }),
});

/** 点对话里的证据 [i]：摊开右侧产出板，定位到这一条并展开片段 */
function openCitation(source: Citation): void {
  activeCitation.value = source;
  drawerOpen.value = true;
}

/** 缩略图点开 = 在本页全屏看，不再跳新标签页：教学的「看效果」就在这一步 */
function openPreview(artifact: ArtifactRef): void {
  previewing.value = artifact;
}

/** 第一份产物落地时，宽屏自动摊开右侧产出板；窄屏保持收起，卡片跟在对话后面 */
watch(() => task.state.artifacts.length, (count, prev) => {
  if (count > 0 && prev === 0 && window.matchMedia('(min-width: 1120px)').matches) drawerOpen.value = true;
});

const initialPrompt = computed(() => (typeof route.query.prompt === 'string' ? route.query.prompt : ''));
const started = computed(() => Boolean(task.state.taskId));
const active = computed(() => task.state.busy || task.state.status === 'running' || task.state.status === 'awaiting_approval'
  // 已提交、事件还没来：算作在跑，界面给出「正在思考」而不是静默
  || (Boolean(task.state.taskId) && task.state.status === 'created'));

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
  prompt: lastPrompt.value || (task.turns.value.at(-1)?.prompt ?? ''),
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
  // 多轮对话：按轮次切片，避免第二轮的输出混进第一轮、一直往下堆
  turns: task.slices(),
}));

/** 当前正在做什么：取最近一条 thinking.hint，比一直转圈有用 */
const stageText = computed(() => {
  const hints = task.state.events.filter((event) => event.type === 'thinking.hint');
  const last = hints[hints.length - 1];
  return last && last.type === 'thinking.hint' ? last.stage : '';
});
// 顶栏「新对话」清空任务后，本页的局部草稿状态跟着归零（控制器只在当前 Agent 页响应）
watch(() => task.state.taskId, (id) => {
  if (id) return;
  lastPrompt.value = '';
  drawerOpen.value = false;
});

function fill(text: string): void {
  composer.value?.fill(text);
}

function onSubmit(payload: { prompt: string; sandbox: 'read-only' | 'workspace-write'; reasoningEffort?: 'low' | 'medium' | 'high' }): void {
  sandbox.value = payload.sandbox;
  lastPrompt.value = payload.prompt;
  // 已有任务 = 追问：走服务端续跑，不清空既有对话；新会话才 start
  const isFollowUp = Boolean(task.state.taskId);
  void (isFollowUp
    ? task.followUp(payload.prompt, payload.reasoningEffort)
    : task.start({
        platform: route.query.agent === 'general' ? 'general' : 'teaching',
        prompt: payload.prompt,
        kbBaseIds: kbBaseIds.value,
        sandbox: payload.sandbox,
      })
  ).then((ok) => {
    // 提交成功后才收走草稿；失败保留原文，错误条露出原因
    if (ok) composer.value?.clear();
  });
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

// 点工作伙伴带 ?new=1 过来：原地开新会话（上一段先归档进工作空间），同路径换 query 也要生效
watch(() => route.query.new, (flag) => {
  if (flag !== '1') return;
  task.newChat();
  void router.replace({ query: { ...route.query, new: undefined } });
}, { immediate: true });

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

</script>

<style scoped>
.cites { margin-top: var(--space-4); }
.cites__title { margin: 0 0 6px; font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.cites__list { margin: 0; padding-left: 18px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); line-height: 1.7; }
.cites__item { border: 0; background: transparent; padding: 0; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.cites__item:hover { color: var(--color-text-secondary); }
.cites__item--on { color: var(--color-primary); }
.cites__no { color: var(--color-text-tertiary); margin-right: 2px; }
.cites__snippet { margin: 4px 0 8px; padding: 8px 10px; border-left: 2px solid var(--color-primary); border-radius: 0 var(--radius-xs) var(--radius-xs) 0; background: var(--color-surface-hover); color: var(--color-text-secondary); line-height: 1.7; white-space: pre-wrap; }

/* 宽屏时产出板常驻右栏，对话里的卡片隐藏，避免同一批产物出现两次 */
@media (min-width: 1120px) {
  .wall--narrow { display: none; }
}

/* 右栏自己滚：抽屉容器是 overflow:hidden，内容多时不能把面板顶破 */
.drawer { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
</style>