<template>
  <AgentChat
    title="竞赛 Agent"
    subtitle="赛程时间线 · 规程要点 · 联网检索"
    initial="赛"
    :centered="!started"
    :follow="task.state.events.length"
    drawer-available
    drawer-width="380px"
    v-model:drawer-open="drawerOpen"
    drawer-title="赛程与信息源"
  >
    <template #actions>
      <AppTag :tone="nodes.length ? 'neutral' : 'warning'">{{ nodes.length ? nodes.length + ' 个节点' : '待采集' }}</AppTag>
      <WatchStrip ref="watchStrip" :sources="sources" />
      <AppButton size="sm" variant="ghost" @click="sourceOpen = true">信息源</AppButton>
      <AppButton v-if="active" size="sm" variant="ghost" @click="task.cancel()">停止</AppButton>
      <AppButton v-if="started" size="sm" variant="ghost" @click="newChat">新对话</AppButton>
    </template>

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
      <AgentThread :input="thread" @preview="noopArtifact" @download="noopArtifact" />
      <AgentApprovalCard v-if="task.state.approval" :approval="task.state.approval" @decide="task.decide" />
      <p v-if="runline" class="runline"><span class="runline__dot" />{{ runline }}</p>
    </template>

    <template #composer>
      <AgentComposer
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
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import {
  AgentApprovalCard, AgentChat, AgentComposer, AgentStage, AgentThread,
  AppButton, AppTag, runningLabel, type StageSuggestion, type TranscriptInput,
  useCapabilityCatalog,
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
import NodePreview from './components/side/NodePreview.vue';
import WatchStrip from './components/WatchStrip.vue';
import SourceDrawer from './components/side/SourceDrawer.vue';
import SidePanel from './components/side/SidePanel.vue';

const TAGLINE = '给我一句目标：我去官方入口铺源采集、抽取带证据的赛程节点，再落成时间轴与规程文件。';
const PLACEHOLDER = '例如：铺开官方信息源，采集省赛的赛程与报名时间，生成时间轴';
const SUGGESTIONS: StageSuggestion[] = [
  { label: '铺开官方信息源并采集赛程', prompt: '铺开官方信息源，采集省赛的赛程与报名时间，生成时间轴', icon: 'globe' },
  { label: '核对报名截止与待确认项', prompt: '核对已采集赛程里的报名时间和截止时间，把有疑问的节点标成待核对', icon: 'shield' },
  { label: '汇总规程要点成一份简报', prompt: '汇总规程要点，产出一份赛事简报文件放在工作区', icon: 'clipboard' },
  { label: '列出已登记源最近采集状态', prompt: '列出当前已登记的赛事信息源，说明每个源最近的采集状态', icon: 'search' },
];

const route = useRoute();
const task = useAgentTask();
const sources = ref<CompSource[]>([]);
const nodes = ref<CompNode[]>([]);
const files = ref<CompFile[]>([]);
const remote = ref<CompRemoteFile[]>([]);
const presets = ref<CompPreset[]>([]);
const presetScopes = ref<string[]>([]);
const presetMsg = ref('');
const groups = ref<Record<string, number>>({});
const needsReview = ref(0);
const lastRunAt = ref('');
const error = ref('');
const runText = ref('');
const workspace = ref('');
const modelLabel = ref('');
const sandbox = ref<'read-only' | 'workspace-write'>('workspace-write');
const lastPrompt = ref('');
const drawerOpen = ref(true);
const sourceOpen = ref(false);
const previewing = ref<CompNode | null>(null);
const composer = ref<{ fill: (text: string) => void } | null>(null), watchStrip = ref<{ load: () => Promise<void> } | null>(null);

const started = computed(() => Boolean(task.state.taskId));
const collecting = ref(false);
const active = computed(() => task.state.busy || task.state.status === 'running' || task.state.status === 'awaiting_approval');
const busy = computed(() => active.value || collecting.value);
const brokenSources = computed(() => sources.value.filter((s) => s.lastStatus === 'failed'));
const lastRunText = computed(() => (lastRunAt.value ? lastRunAt.value.slice(0, 16).replace('T', ' ') : '未采集'));

const stageText = computed(() => {
  const hints = task.state.events.filter((event) => event.type === 'thinking.hint');
  const last = hints[hints.length - 1];
  return last && last.type === 'thinking.hint' ? last.stage : '';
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
const runline = computed(() => (active.value ? runningLabel(thread.value) : ''));

function fill(text: string): void {
  composer.value?.fill(text);
}
/** 对话里的产物按钮只负责把信息源抽屉打开：产品件的预览入口归右侧时间线 */
function noopArtifact(artifact: ArtifactRef): void {
  void artifact;
  sourceOpen.value = true;
}

function onSidebarMessage(message: string): void {
  runText.value = message;
  void refresh();
}

async function onSubmit(payload: { prompt: string; sandbox: 'read-only' | 'workspace-write' }): Promise<void> {
  sandbox.value = payload.sandbox;
  lastPrompt.value = payload.prompt;
  error.value = '';
  await task.start({ platform: 'competition', prompt: payload.prompt, kbBaseIds: [], sandbox: payload.sandbox });
  if (task.state.status === 'completed') await refresh().catch(() => undefined);
}

function newChat(): void {
  task.reset();
  lastPrompt.value = '';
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
    await refresh();
  } catch (err) {
    runText.value = '采集失败：' + (err instanceof Error ? err.message : String(err));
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

onMounted(async () => {
  const initial = typeof route.query.prompt === 'string' ? route.query.prompt : '';
  if (initial) composer.value?.fill(initial);
  /** 宽屏常驻时间线（查时间是这个模块的主动作）；窄屏先收起，点顶部按钮再展开 */
  drawerOpen.value = window.innerWidth >= 1120;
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
  await loadPresets();
  try {
    await refresh();
  } catch (err) {
    error.value = '加载失败：' + (err instanceof Error ? err.message : String(err));
  }
});

onBeforeUnmount(() => task.dispose());
</script>

<style scoped>
.runline { display: flex; align-items: center; gap: 8px; max-width: 760px; margin: 0 auto; padding: 6px 0 2px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.runline__dot { width: 6px; height: 6px; border-radius: 50%; background: var(--color-accent); animation: pulse 1.1s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .3; } }
.note p { margin: 0 0 4px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); line-height: 1.6; }

</style>