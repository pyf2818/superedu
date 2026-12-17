<template>
  <AgentChat
    title="竞赛 Agent"
    @profile="openMind('competition')"
    subtitle="赛程时间线 · 规程要点 · 联网检索"
    initial="赛"
    :centered="!started"
    :follow="task.state.events.length + task.state.output.length"
    drawer-available
    resizable-drawer
    drawer-storage-key="superedu:comp-aside-width"
    drawer-width="380px"
    v-model:drawer-open="drawerOpen"
    drawer-title="赛程与信息源"
  >
    <template #actions>
      <AppTag :tone="nodes.length ? 'neutral' : 'warning'">{{ nodes.length ? nodes.length + ' 个节点' : '待采集' }}</AppTag>
      <AppButton size="sm" variant="ghost" @click="sourceOpen = true">信息源</AppButton>
      <AppButton size="sm" variant="ghost" @click="libraryOpen = true">赛事库</AppButton>
      <AppButton v-if="active" size="sm" variant="ghost" @click="task.cancel()">停止</AppButton>
    </template>

    <!-- 错误条固定在正文顶部：提交失败、断线都在这里露出来，不随欢迎页/对话切换消失 -->
    <AgentErrorBar :message="task.state.error || task.state.streamError" :reconnectable="Boolean(task.state.streamError)" :busy="active" @reconnect="task.reconnect()" />

    <template v-if="!started">
      <AgentStage
        name="竞赛 Agent"
        initial="赛"
        :tagline="TAGLINE"
        :suggestions="SUGGESTIONS"
        @pick="fill"
      />
    </template>

    <template v-else>
      <AgentThread :busy="active" :input="thread" :actions="threadActions.actions" v-on="threadActions.on" @preview="noopArtifact" @download="noopArtifact" />
      <AgentApprovalCard v-if="task.state.approval" :approval="task.state.approval" @decide="task.decide" />
    </template>

    <template #composer>
      <AgentComposer
        agent-id="competition"
        @open-builder="openBuilder('competition', $event)"
        ref="composer" :model="modelLabel" :workspace="workspace"
        :sandbox="sandbox" :busy="active" :placeholder="PLACEHOLDER" options-label="采集口径"
        @submit="onSubmit" @update:sandbox="sandbox = $event"
        :catalog="capabilities" :catalog-error="capabilityError"
      >
        <template #options>
          <div class="note">
            <p>只认官方页面与官方原文；抽不到日期就标「待核对」，不做推测。</p>
            <p>右侧检索结果只是候选入口，加入后立即真抓一次，抓不到不装成功。</p>
            <p v-if="lastRunText">上次采集：{{ lastRunText }}</p>
          </div>
        </template>
      </AgentComposer>
    </template>

    <template #drawer>
      <!-- 巡检状态从顶栏挪到右栏「赛程与信息源」顶部：它属于信息源的日常维护，不该挤占对话页眉 -->
      <WatchStrip ref="watchStrip" :sources="sources" />
      <SidePanel
        :nodes="nodes"
        :needs-review="needsReview"
        :last-run-at="lastRunAt"
        :busy="busy"
        @open="previewing = $event"
        @collect="runCollect()"
        @changed="onSidebarMessage"
        @ask="fill"
      />
    </template>
  </AgentChat>

  <LibraryModal v-if="libraryOpen" @close="libraryOpen = false" @ask="(text: string) => { libraryOpen = false; fill(text); }" />
  <NodePreview v-if="previewing" :node="previewing" @close="previewing = null" />
  <SourceDrawer
    v-if="sourceOpen"
    :presets="presets"
    :preset-scopes="presetScopes"
    :preset-msg="presetMsg"
    :busy="busy"
    :sources="sources"
    :groups="groups"
    :broken-sources="brokenSources"
    :files="files"
    :remote="remote"
    :run-text="runText"
    :error="error"
    @close="sourceOpen = false"
    @import="onImportPresets"
    @add="onAdd"
    @collect="runCollect"
    @retry="runCollect"
    @upload="onUpload"
  />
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
  addCompSource, collectCompSources, fetchCompFiles, fetchCompPresets, fetchCompSources, fetchCompTimeline,
  fetchHealth, fetchWorkspace, importCompPresets, uploadCompFile,
  type CompFile, type CompNode, type CompPreset, type CompRemoteFile, type CompSource,
  fetchCapabilities,
} from '../../app/api-client.ts';
/** 内核相同：工具、通道、分级都来自同一份目录 */
const { catalog: capabilities, error: capabilityError } = useCapabilityCatalog(() => fetchCapabilities('competition'));
import { useAgentTask } from '../../shared/useAgentTask.ts';
import { pushToast } from '../../shared/toast.ts';
import { useThreadActions } from '../../shared/thread-actions.ts';
import NodePreview from './components/side/NodePreview.vue';
import LibraryModal from './components/LibraryModal.vue';
import { PLACEHOLDER, SUGGESTIONS, TAGLINE } from './copy.ts';
import WatchStrip from './components/WatchStrip.vue';
import SourceDrawer from './components/side/SourceDrawer.vue';
import SidePanel from './components/side/SidePanel.vue';

const route = useRoute(), router = useRouter();
const task = useAgentTask();
const threadActions = useThreadActions({ push: (to) => router.push(to), studioPath: '/office', promptOf: () => lastPrompt.value || (task.turns.value.at(-1)?.prompt ?? ''),
  retry: () => void task.start({ platform: 'competition', prompt: lastPrompt.value, kbBaseIds: [], sandbox: sandbox.value }) });
const sources = ref<CompSource[]>([]), nodes = ref<CompNode[]>([]), files = ref<CompFile[]>([]);
const remote = ref<CompRemoteFile[]>([]), presets = ref<CompPreset[]>([]), presetScopes = ref<string[]>([]);
const presetMsg = ref(''), groups = ref<Record<string, number>>({}), needsReview = ref(0), lastRunAt = ref('');
const error = ref(''), runText = ref(''), workspace = ref(''), modelLabel = ref(''), lastPrompt = ref('');
const sandbox = ref<'read-only' | 'workspace-write'>('workspace-write');
const drawerOpen = ref(true), sourceOpen = ref(false), libraryOpen = ref(false), previewing = ref<CompNode | null>(null);
const composer = ref<{ fill: (text: string) => void; clear: () => void } | null>(null), watchStrip = ref<{ load: () => Promise<void> } | null>(null);

const started = computed(() => Boolean(task.state.taskId)), collecting = ref(false);
const active = computed(() => task.state.busy || task.state.status === 'running' || task.state.status === 'awaiting_approval'
  // 已提交、事件还没来：算作在跑，界面给出「正在思考」而不是静默
  || (Boolean(task.state.taskId) && task.state.status === 'created'));
const busy = computed(() => active.value || collecting.value);
const brokenSources = computed(() => sources.value.filter((s) => s.lastStatus === 'failed'));
const lastRunText = computed(() => (lastRunAt.value ? lastRunAt.value.slice(0, 16).replace('T', ' ') : '未采集'));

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

function fill(text: string): void {
  composer.value?.fill(text);
}

function noopArtifact(artifact: ArtifactRef): void {
  void artifact;
  sourceOpen.value = true;
}

function onSidebarMessage(message: string): void {
  runText.value = message;
  void refresh();
}

async function onSubmit(payload: { prompt: string; sandbox: 'read-only' | 'workspace-write'; reasoningEffort?: 'low' | 'medium' | 'high' }): Promise<void> {
  sandbox.value = payload.sandbox;
  lastPrompt.value = payload.prompt;
  error.value = '';
  const ok = task.state.taskId
    ? await task.followUp(payload.prompt, payload.reasoningEffort)
    : await task.start({ platform: 'competition', prompt: payload.prompt, kbBaseIds: [], sandbox: payload.sandbox });
  if (ok) composer.value?.clear();
  if (task.state.status === 'completed') await refresh().catch(() => undefined);
}

async function refresh(): Promise<void> {
  const [src, timeline, fileList] = await Promise.all([fetchCompSources(), fetchCompTimeline(), fetchCompFiles()]);
  sources.value = src.items;
  lastRunAt.value = src.lastRunAt ?? '';
  groups.value = timeline.groups;
  needsReview.value = timeline.needsReview;
  nodes.value = timeline.nodes;
  files.value = fileList.items;
  remote.value = fileList.remote;
  void watchStrip.value?.load();
}

async function runCollect(sourceId?: string | unknown): Promise<void> {
  const id = typeof sourceId === 'string' ? sourceId : undefined;
  collecting.value = true;
  runText.value = '采集中…';
  try {
    const result = await collectCompSources(id ? { sourceId: id } : {});
    runText.value = '成功 ' + result.okSources + ' 个源，新增 ' + result.addedNodes + ' 个节点';
    const failed = sources.value.filter((s) => s.lastStatus === 'failed');
    if (failed.length) {
      pushToast({ tone: 'error', title: '信息源采集失败 ' + failed.length + ' 个', detail: failed.map((s) => s.name).join('、') });
    } else {
      pushToast({ tone: 'success', title: '采集完成', detail: runText.value });
    }
    await refresh();
  } catch (err) {
    runText.value = '采集失败：' + (err instanceof Error ? err.message : String(err));
    pushToast({ tone: 'error', title: '信息源采集失败', detail: runText.value });
  } finally {
    collecting.value = false;
  }
}

async function onAdd(payload: { name: string; kind: 'http' | 'local'; url?: string; text?: string }): Promise<void> {
  try {
    await addCompSource(payload);
    await refresh();
  } catch (err) {
    error.value = '登记信息源失败：' + (err instanceof Error ? err.message : String(err));
    pushToast({ tone: 'error', title: '登记信息源失败', detail: error.value });
  }
}

async function onImportPresets(ids: string[]): Promise<void> {
  try {
    const result = await importCompPresets(ids);
    presetMsg.value = '新增 ' + result.added.length + ' 个，跳过 ' + result.skipped.length + ' 个';
    await refresh();
    await loadPresets();
  } catch (err) {
    presetMsg.value = '导入失败：' + (err instanceof Error ? err.message : String(err));
  }
}

async function onUpload(payload: { name: string; text: string }): Promise<void> {
  try {
    await uploadCompFile(payload.name, payload.text);
    await refresh();
  } catch (err) {
    error.value = '上传失败：' + (err instanceof Error ? err.message : String(err));
    pushToast({ tone: 'error', title: '信息源文件上传失败', detail: error.value });
  }
}

async function loadPresets(): Promise<void> {
  try {
    const list = await fetchCompPresets();
    presets.value = list.items;
    presetScopes.value = list.scopes;
  } catch {
    presets.value = [];
  }
}

// 点工作伙伴带 ?new=1 过来：原地开新会话（上一段先归档进工作空间），同路径换 query 也要生效
watch(() => route.query.new, (flag) => {
  if (flag !== '1') return;
  task.newChat();
  void router.replace({ query: { ...route.query, new: undefined } });
}, { immediate: true });

onMounted(async () => {
  /** 首页带过来的初始指令：填进输入框，不代用户直接发 */
  const initial = typeof route.query.prompt === 'string' ? route.query.prompt : '';
  if (initial) composer.value?.fill(initial);
  /** 宽屏常驻时间线（查时间是这个模块的主动作）；窄屏先收起，点顶部按钮再展开 */
  drawerOpen.value = window.matchMedia('(min-width: 1120px)').matches;
  workspace.value = (await fetchWorkspace().catch(() => null))?.workspace ?? '';
  modelLabel.value = (await fetchHealth().catch(() => null))?.model ?? '';
  await loadPresets();
  try {
    await refresh();
  } catch (err) {
    error.value = '加载失败：' + (err instanceof Error ? err.message : String(err));
    pushToast({ tone: 'error', title: '竞赛信息源加载失败', detail: error.value });
  }
});

</script>

<style scoped>
.note p { margin: 0 0 4px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); line-height: 1.6; }

</style>