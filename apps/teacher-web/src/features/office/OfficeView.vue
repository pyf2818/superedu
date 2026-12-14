<!--
  办公 Agent：左边说要做的事，右边是真文件编辑器。
  办公的产出是「能直接交出去的文件」——所以右侧板常驻、可改可存，不是只读预览；
  点对话里的产物就落到右侧同一份文件上，避免在两处之间来回找。
-->
<template>
  <AgentChat
    title="办公 Agent"
    subtitle="文件编辑 · 表格核对 · 公文起草"
    initial="办"
    :centered="!started"
    :follow="task.state.events.length"
    drawer-available
    drawer-width="clamp(380px, 46%, 760px)"
    v-model:drawer-open="drawerOpen"
    drawer-title="文件编辑器"
  >
    <template #actions>
      <AppTag v-if="started" :tone="statusTone">{{ statusLabel }}</AppTag>
      <AppButton v-if="active" size="sm" variant="ghost" @click="task.cancel()">停止</AppButton>
      <AppButton v-if="started" size="sm" variant="ghost" @click="newChat">新对话</AppButton>
    </template>

    <AgentStage
      v-if="!started"
      name="办公 Agent"
      initial="办"
      :tagline="TAGLINE"
      :suggestions="SUGGESTIONS"
      @pick="fill"
    />

    <template v-else>
      <AgentThread :input="thread" @preview="openArtifact" @download="download" />
      <AgentApprovalCard v-if="task.state.approval" :approval="task.state.approval" @decide="task.decide" />
      <p v-if="runline" class="runline"><span class="runline__dot" />{{ runline }}</p>
    </template>

    <template #composer>
      <AgentComposer
        ref="composer"
        :model="modelLabel"
        :workspace="workspace"
        :sandbox="sandbox"
        :busy="active"
        :placeholder="PLACEHOLDER"
        :options-label="selected ? '源表 · ' + selected : '未选源表'"
        @submit="onSubmit"
        @update:sandbox="sandbox = $event"
        :catalog="capabilities"
        :catalog-error="capabilityError"
      >
        <template #options>
          <div class="picker">
            <header class="picker__head">数据文件<span>{{ files.length }} 个</span></header>
            <button
              v-for="file in files"
              :key="file.name"
              type="button"
              class="picker__row"
              :class="{ 'picker__row--on': file.name === selected }"
              @click="selected = file.name"
            >
              <AppIcon name="folder" :size="13" />
              <span class="picker__name">{{ file.name }}</span>
              <span class="picker__meta">{{ file.rows }} 行</span>
            </button>
            <p v-if="!files.length" class="picker__empty">工作区 uploads/ 下还没有表格：把 CSV 放进工作区或到「我的资料」上传。</p>
          </div>
        </template>
      </AgentComposer>
    </template>

    <template #drawer>
      <EditorPanel :editor="editor" @upload="upload" />
    </template>
  </AgentChat>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import {
  AgentApprovalCard, AgentChat, AgentComposer, AgentStage, AgentThread,
  AppButton, AppIcon, AppTag, runningLabel, type StageSuggestion, type TranscriptInput,
  useCapabilityCatalog,
} from '@superedu/ui';
import type { ArtifactRef } from '@superedu/sdk';
import {
  artifactUrl, fetchHealth, fetchInputFiles, fetchWorkspace, uploadInputFile, type InputFile,
  fetchCapabilities,
} from '../../app/api-client.ts';

/** 每个 Agent 的内核相同：工具、通道、分级都来自这份目录 */
const { catalog: capabilities, error: capabilityError } = useCapabilityCatalog(() => fetchCapabilities('office'));
import { useAgentTask } from '../../shared/useAgentTask.ts';
import EditorPanel from './components/editor/EditorPanel.vue';
import { useDocEditor } from './composables/useDocEditor.ts';

const TAGLINE = '表格汇总、两表比对、公文起草都在本机工作区里完成：能读源表、能改文件，对外提交前一定先问你。';
const PLACEHOLDER = '例如：按班级汇总技能大赛报名表总分，并核对这份表能不能直接用于报送';

const SUGGESTIONS: StageSuggestion[] = [
  { label: '汇总报名表总分并核对能否报送', prompt: '按班级汇总技能大赛报名表的总分，并核对这份表能不能直接用于报送', icon: 'chart' },
  { label: '两表比对，找出只在一张表里的记录', prompt: '把实训成绩汇总表和技能大赛报名表按班级做比对，列出只在其中一张表出现的记录', icon: 'grid' },
  { label: '起草技能大赛报名通知', prompt: '起草一份关于技能大赛报名的通知，说明对象、时间、材料与联系人', icon: 'clipboard' },
  { label: '把汇总结果报送教务处（需确认）', prompt: '把技能大赛报名汇总结果报送教务处，并生成一份报送说明', icon: 'shield' },
];

const route = useRoute();
const task = useAgentTask();
const editor = useDocEditor();
const { refresh: refreshDocs, open: openDoc } = editor;
const files = ref<InputFile[]>([]);
const selected = ref('');
const workspace = ref('');
const modelLabel = ref('');
const sandbox = ref<'read-only' | 'workspace-write'>('workspace-write');
const lastPrompt = ref('');
const drawerOpen = ref(false);
const composer = ref<{ fill: (text: string) => void } | null>(null);

const started = computed(() => Boolean(task.state.taskId));
const active = computed(() => task.state.busy || task.state.status === 'running' || task.state.status === 'awaiting_approval');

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

function onSubmit(payload: { prompt: string; sandbox: 'read-only' | 'workspace-write' }): void {
  if (!payload.prompt.trim()) return;
  sandbox.value = payload.sandbox;
  lastPrompt.value = payload.prompt;
  void task.start({
    platform: 'office',
    prompt: payload.prompt,
    attachments: selected.value ? [selected.value] : [],
    kbBaseIds: [],
    sandbox: payload.sandbox,
  });
}

function newChat(): void {
  task.reset();
  lastPrompt.value = '';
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

async function refresh(): Promise<void> {
  try {
    const res = await fetchInputFiles();
    files.value = res.items;
    if (!selected.value && res.items[0]) selected.value = res.items[0].name;
  } catch {
    files.value = [];
  }
}

async function upload(payload: { name: string; text: string }): Promise<void> {
  try {
    await uploadInputFile(payload.name, payload.text);
    await refresh();
    await refreshDocs();
    // 存完立刻打开：用户刚粘的表，就在右边等着改
    await openDoc(payload.name);
  } catch (err) {
    task.state.error = '保存数据文件失败：' + (err instanceof Error ? err.message : String(err));
  }
}

onMounted(async () => {
  const initial = typeof route.query.prompt === 'string' ? route.query.prompt : '';
  if (initial) composer.value?.fill(initial);
  await refresh();
  await refreshDocs();
  /** 从资料库点「在编辑器打开」带 ?doc= 过来：直接摊开编辑器改这份文件 */
  const target = typeof route.query.doc === 'string' ? route.query.doc : '';
  if (target) {
    drawerOpen.value = true;
    await openDoc(target).catch(() => undefined);
  }
  /** 宽屏默认摊开编辑器（办公的核心动作是改文件）；窄屏先收起，别一进来就用浮层盖住对话 */
  if (!target) drawerOpen.value = window.innerWidth >= 1120;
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

void upload;
</script>

<style scoped>
.runline { display: flex; align-items: center; gap: 8px; max-width: 760px; margin: 0 auto; padding: 6px 0 2px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.runline__dot { width: 6px; height: 6px; border-radius: 50%; background: var(--color-accent); animation: pulse 1.1s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .3; } }

.picker { display: grid; gap: 2px; }
.picker__head { display: flex; justify-content: space-between; margin-bottom: 4px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.picker__row {
  display: flex; align-items: center; gap: 8px; padding: 5px 8px; border: 1px solid transparent; border-radius: var(--radius-sm);
  background: transparent; color: var(--color-text-secondary); font-size: var(--font-size-xs); cursor: pointer; text-align: left;
}
.picker__row:hover { background: var(--color-surface-hover); }
.picker__row--on { border-color: var(--color-accent); color: var(--color-text-primary); }
.picker__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.picker__meta { margin-left: auto; color: var(--color-text-tertiary); flex: none; }
.picker__empty { margin: 4px 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>