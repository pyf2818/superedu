<!--
  办公 Agent：左边说要做的事，右边是真文件编辑器。
  办公的产出是「能直接交出去的文件」——所以右侧板常驻、可改可存，不是只读预览；
  点对话里的产物就落到右侧同一份文件上，避免在两处之间来回找。
-->
<template>
  <AgentChat
    title="办公 Agent"
    @profile="openMind('office')"
    subtitle="文件编辑 · 表格核对 · 公文起草"
    initial="办"
    :centered="!started"
    :follow="task.state.events.length + task.state.output.length"
    drawer-available
    :drawer-initial="560"
    drawer-storage-key="superedu:office-drawer-width"
    v-model:drawer-open="drawerOpen"
    drawer-title="文件编辑器"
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
      name="办公 Agent"
      initial="办"
      :tagline="TAGLINE"
      :suggestions="SUGGESTIONS"
      @pick="fill"
    />

    <template v-else>
      <AgentThread :busy="active" :input="thread" :actions="threadActions.actions" v-on="threadActions.on" @preview="openArtifact" @download="download" />
      <AgentApprovalCard v-if="task.state.approval" :approval="task.state.approval" @decide="task.decide" />
    </template>

    <template #composer>
      <AgentComposer
        agent-id="office"
        @open-builder="openBuilder('office', $event)"
        ref="composer"
        :model="modelLabel"
        :workspace="workspace"
        :sandbox="sandbox"
        :busy="active"
        :placeholder="PLACEHOLDER"
        :options-label="sourcesLabel"
        @submit="onSubmit"
        @update:sandbox="sandbox = $event"
        :catalog="capabilities"
        :catalog-error="capabilityError"
      >
        <template #options>
          <OfficeSourcePicker
            :tables="shownFiles"
            :bases="shownBases"
            :docs="shownDocs"
            :groups="shownGroups"
            v-model:table="table"
            v-model:keyword="keyword"
            :base-ids="baseIds"
            :material-ids="materialIds"
            :note="note"
            @toggle-base="toggleBase"
            @toggle-material="toggleMaterial"
            @toggle-group="toggleGroup"
          />
        </template>
      </AgentComposer>
    </template>

    <template #drawer>
      <EditorPanel :editor="editor" @upload="upload" />
    </template>
  </AgentChat>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  AgentApprovalCard, AgentChat, AgentComposer, AgentErrorBar, AgentStage, AgentThread,
  AppButton, AppTag, type TranscriptInput,
  useCapabilityCatalog, openBuilder, openMind,
} from '@superedu/ui';
import type { ArtifactRef } from '@superedu/sdk';
import {
  artifactUrl, fetchHealth, uploadInputFile, fetchWorkspace,
  fetchCapabilities,
} from '../../app/api-client.ts';

/** 每个 Agent 的内核相同：工具、通道、分级都来自这份目录 */
const { catalog: capabilities, error: capabilityError } = useCapabilityCatalog(() => fetchCapabilities('office'));
import { useAgentTask } from '../../shared/useAgentTask.ts';
import { useThreadActions } from '../../shared/thread-actions.ts';
import EditorPanel from './components/editor/EditorPanel.vue';
import OfficeSourcePicker from './components/OfficeSourcePicker.vue';
import { useDocEditor } from './composables/useDocEditor.ts';
import { useOfficeSources } from './composables/useOfficeSources.ts';
import { PLACEHOLDER, SUGGESTIONS, TAGLINE } from './copy.ts';


const route = useRoute();
const router = useRouter();
const task = useAgentTask();
// 输入框要带的「数据与资料」：源表、知识库、关联资料
const {
  table, baseIds, materialIds, keyword, note,
  shownFiles, shownBases, shownDocs, shownGroups,
  refresh: refreshSources, toggleBase, toggleMaterial, toggleGroup, buildMaterials, summary,
} = useOfficeSources();
// 正文动作条：重试 / 存素材 / 分支（办公页本身就在创作台，不重复给「送进创作台」）
const threadActions = useThreadActions({ push: (to) => router.push(to), studioPath: '',
  promptOf: () => lastPrompt.value || (task.turns.value.at(-1)?.prompt ?? ''),
  retry: () => void runTask(lastPrompt.value || (task.turns.value.at(-1)?.prompt ?? ''), sandbox.value, true) });
const editor = useDocEditor();
const { refresh: refreshDocs, open: openDoc } = editor;
const workspace = ref('');
const modelLabel = ref('');
const sandbox = ref<'read-only' | 'workspace-write'>('workspace-write');
const lastPrompt = ref('');
const drawerOpen = ref(false);
const composer = ref<{ fill: (text: string) => void; clear: () => void } | null>(null);

const started = computed(() => Boolean(task.state.taskId));
const active = computed(() => task.state.busy || task.state.status === 'running' || task.state.status === 'awaiting_approval'
  // 已提交、事件还没来：算作在跑，界面给出「正在思考」而不是静默
  || (Boolean(task.state.taskId) && task.state.status === 'created'));

/** 输入框下方的胶囊：当前带着源表、知识库与几份资料 */
const sourcesLabel = computed(() => summary());

const statusLabel = computed(() => {
  const map: Record<string, string> = {
    created: '待提交', running: '执行中', awaiting_approval: '等待确认', paused: '已暂停',
    completed: '已完成', failed: '失败', needs_revision: '待复核', cancelled: '已停止',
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

const stageText = computed(() => {
  const hints = task.state.events.filter((event) => event.type === 'thinking.hint');
  const last = hints[hints.length - 1];
  return last && last.type === 'thinking.hint' ? last.stage : '';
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
// 顶栏「新对话」清空任务后，本页的局部草稿状态跟着归零（控制器只在当前 Agent 页响应）
watch(() => task.state.taskId, (id) => { if (!id) lastPrompt.value = ''; });

/** 新产物落盘后清单与当前文件跟着刷新：否则会出现「刚生成却看不到」 */
watch(() => task.state.artifacts.length, async (now, before) => {
  if (now === before) return;
  await refreshDocs();
  const latest = task.state.artifacts[now - 1];
  if (latest?.fileName) await openDoc(latest.fileName);
});

function fill(text: string): void {
  composer.value?.fill(text);
}

/**
 * 提交任务：源表进 attachments、知识库进 kbBaseIds、关联资料正文随任务带进去。
 * retry=true 时按「追问」续跑既有任务，不重开会话。
 */
async function runTask(prompt: string, mode: 'read-only' | 'workspace-write', retry = false): Promise<boolean> {
  const materials = await buildMaterials();
  const common = {
    platform: 'office' as const,
    prompt,
    attachments: table.value ? [table.value] : [],
    kbBaseIds: baseIds.value,
    materials,
    sandbox: mode,
  };
  if (retry && task.state.taskId) return task.followUp(prompt);
  return task.start(common);
}

function onSubmit(payload: { prompt: string; sandbox: 'read-only' | 'workspace-write'; reasoningEffort?: 'low' | 'medium' | 'high' }): void {
  if (!payload.prompt.trim()) return;
  sandbox.value = payload.sandbox;
  lastPrompt.value = payload.prompt;
  void runTask(payload.prompt, payload.sandbox).then((ok) => {
    // 提交成功后才收走草稿；失败保留原文，错误条露出原因
    if (ok) composer.value?.clear();
  });
}

/** 点对话里的产物 = 在右侧打开它：办公的下一步几乎总是「改这份文件」 */
function openArtifact(artifact: ArtifactRef): void {
  if (!artifact.fileName) return;
  drawerOpen.value = true;
  void openDoc(artifact.fileName);
}

function download(artifact: ArtifactRef): void {
  if (!artifact.fileName) return;
  const link = document.createElement('a');
  link.href = artifactUrl(artifact.fileName);
  link.download = artifact.fileName;
  link.click();
}

async function upload(payload: { name: string; text: string }): Promise<void> {
  try {
    await uploadInputFile(payload.name, payload.text);
    await refreshSources();
    await refreshDocs();
    // 存完立刻打开：用户刚粘的表，就在右边等着改
    await openDoc(payload.name);
  } catch (err) {
    task.state.error = '保存数据文件失败：' + (err instanceof Error ? err.message : String(err));
  }
}

// 点工作伙伴带 ?new=1 过来：原地开新会话（上一段先归档进工作空间），同路径换 query 也要生效
watch(() => route.query.new, (flag) => {
  if (flag !== '1') return;
  task.newChat();
  void router.replace({ query: { ...route.query, new: undefined } });
}, { immediate: true });

onMounted(async () => {
  const initial = typeof route.query.prompt === 'string' ? route.query.prompt : '';
  if (initial) composer.value?.fill(initial);
  await refreshSources();
  await refreshDocs();
  /** 从资料库点「在编辑器打开」带 ?doc= 过来：直接摊开编辑器改这份文件 */
  const target = typeof route.query.doc === 'string' ? route.query.doc : '';
  if (target) {
    drawerOpen.value = true;
    await openDoc(target).catch(() => undefined);
  }
  /** 宽屏默认摊开编辑器（办公的核心动作是改文件）；窄屏先收起，别一进来就用浮层盖住对话 */
  if (!target) drawerOpen.value = window.matchMedia('(min-width: 1120px)').matches;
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
