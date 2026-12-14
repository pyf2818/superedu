<!--
  融合输入器（对标图1悬浮磨砂输入条 + 图2功能胶囊）：
  支持 / 快捷指令、@ 上下文引入、推理强度（低/中/高）、语音输入、知识库/工作区配置与 + 更多设置。
-->
<template>
  <div class="composer">
    <div class="composer__box" :class="{ 'is-focus': focused, 'is-busy': busy }">
      <ComposerSlashMenu v-if="quickMode" :mode="quickMode" :items="quickItems" @pick="applyQuick" />

      <textarea
        ref="inputEl"
        v-model="draft"
        class="composer__input"
        rows="3"
        :placeholder="placeholder"
        @focus="focused = true"
        @blur="focused = false"
        @keydown.ctrl.enter.prevent="send"
        @keydown.meta.enter.prevent="send"
      />

      <div class="composer__tools">
        <button type="button" class="tool" :class="{ 'is-on': menuOpen }" :title="menuOpen ? '收起设置' : '更多设置：分组、权限、工作空间、能力'" @click="toggleMenu">
          <AppIcon name="plus" :size="15" />
        </button>
        <button type="button" class="tool tool--chip" :class="{ 'is-on': chatOptions.team }" title="切换专家团协同" @click="toggleTeam">
          <AppIcon name="zap" :size="13" />
          <span>{{ chatOptions.team ? '专家团协同' : '单智能体' }}</span>
        </button>
        <button type="button" class="tool tool--chip" :class="{ 'is-on': canWrite }" title="切换工作区读写权限" @click="toggleSandbox">
          <AppIcon name="shield" :size="13" />
          <span>{{ canWrite ? '自动执行' : '只读预览' }}</span>
        </button>
        <span v-if="backgroundTasks.running" class="tool tool--note" :title="'服务端在跑的任务：' + backgroundTasks.running + ' 个'">
          <span class="dot" />{{ backgroundTasks.running }} 个在跑
        </span>
        <span class="spacer" />
        <button type="button" class="effort" :title="'当前推理强度：' + effortLabel + '（点击切换）'" @click="cycleEffort">
          <span class="effort__model">{{ modelLabel }}</span>
          <span class="effort__sep">·</span>
          <span class="effort__lvl">{{ effortLabel }}</span>
        </button>
        <button v-if="voice.supported" type="button" class="tool" :class="{ 'is-on': voice.listening.value }" title="语音输入" @click="voice.toggle()">
          <AppIcon name="mic" :size="15" />
        </button>
        <button type="button" class="send" :disabled="!draft.trim() || busy" title="发送（Ctrl+Enter）" @click="send">
          <AppIcon name="send" :size="15" />
        </button>
      </div>

      <div v-if="menuOpen" class="menu">
        <div class="menu__row">
          <span class="menu__k">工作空间</span>
          <AgentComposerWorkspace :workspace="workspace" :writable="canWrite" />
        </div>
        <div v-if="catalog" class="menu__row menu__row--stack">
          <button type="button" class="menu__link" @click="capOpen = !capOpen">
            这个 Agent 的能力 · {{ catalog.total }} 项 <AppIcon :name="capOpen ? 'chevronDown' : 'chevronRight'" :size="12" />
          </button>
          <div v-if="capOpen" class="menu__panel"><AgentCapabilityPanel :catalog="catalog" :error="catalogError" /></div>
        </div>
        <div v-if="$slots.options" class="menu__row menu__row--stack">
          <button type="button" class="menu__link" @click="optionsOpen = !optionsOpen">
            {{ optionsLabel }} <AppIcon :name="optionsOpen ? 'chevronDown' : 'chevronRight'" :size="12" />
          </button>
          <div v-if="optionsOpen" class="menu__panel menu__panel--plain"><slot name="options" /></div>
        </div>
      </div>
    </div>

    <div class="composer__meta">
      <button v-if="$slots.options" type="button" class="meta" @click="openOptions">
        <AppIcon name="book" :size="12" /> {{ optionsLabel }} <AppIcon name="chevronDown" :size="12" />
      </button>
      <span v-if="workspace" class="meta meta--static">工作区：{{ workspace.split(/[/\\]/).pop() || workspace }}</span>
      <span v-if="progress" class="meta meta--static">任务进程 {{ progress.done }}/{{ progress.total }}</span>
      <span class="meta meta--right">Ctrl+Enter 发送 · 输入 / 或 @ 唤起快捷菜单</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type { CapabilityCatalog, ReasoningEffort } from '@superedu/sdk';
import AppIcon from '../primitives/AppIcon.vue';
import AgentCapabilityPanel from './AgentCapabilityPanel.vue';
import AgentComposerWorkspace from './AgentComposerWorkspace.vue';
import ComposerSlashMenu, { type QuickInsertItem } from './ComposerSlashMenu.vue';
import { backgroundTasks, chatOptions, refreshBackgroundTasks } from './chat-options.ts';
import { useVoiceInput } from './useVoiceInput.ts';

const SLASH_COMMANDS: QuickInsertItem[] = [
  { trigger: '/boppps', label: 'BOPPPS 教学设计', desc: '导入-目标-前测-参与-后测-总结六段教案', insert: '请按 BOPPPS 六段式教学法设计完整教案：' },
  { trigger: '/3d', label: '生成 3D / 交互演示', desc: '单文件 HTML5/Three.js 可交互动画课件', insert: '请编写单文件可交互可视化动画网页，包含分步控制与随堂自测：' },
  { trigger: '/outline', label: '先出大纲待确认', desc: 'Plan Mode：确认结构后再批量渲染课件', insert: '请先给出详细结构大纲供我确认，再生成后续完整产物：' },
  { trigger: '/verify', label: '交叉核对与校验', desc: '对照目标与数据一致性逐项检查', insert: '请核对当前工作区产物与源数据的一致性并标注问题：' },
];

const AT_ITEMS: QuickInsertItem[] = [
  { trigger: '@知识库', label: '检索已选知识库', desc: '强制从课程知识库取证并带 [n] 引用', insert: '请优先检索已选知识库并标注 [n] 原文出处，' },
  { trigger: '@工作区', label: '读取工作区文件', desc: '先扫描工作区目录再动手', insert: '请先列出并读取本机工作区里的相关文件，' },
];

const props = withDefaults(defineProps<{
  modelValue?: string;
  placeholder?: string;
  model?: string;
  workspace?: string;
  sandbox?: 'read-only' | 'workspace-write';
  reasoningEffort?: ReasoningEffort;
  busy?: boolean;
  optionsLabel?: string;
  initialPrompt?: string;
  catalog?: CapabilityCatalog | null;
  catalogError?: string;
  progress?: { done: number; total: number } | null;
}>(), {
  modelValue: '',
  placeholder: '发消息或输入 / 快捷指令、@ 引入知识库与文件…',
  model: '',
  workspace: '',
  sandbox: 'workspace-write',
  reasoningEffort: 'medium',
  busy: false,
  optionsLabel: '检索范围',
  initialPrompt: '',
  catalog: null,
  catalogError: '',
  progress: null,
});

const emit = defineEmits<{
  'update:modelValue': [value: string];
  submit: [payload: { prompt: string; sandbox: 'read-only' | 'workspace-write'; reasoningEffort: ReasoningEffort }];
  'update:sandbox': [mode: 'read-only' | 'workspace-write'];
  'update:reasoningEffort': [effort: ReasoningEffort];
}>();

const draft = ref(props.modelValue || props.initialPrompt);
const effort = ref<ReasoningEffort>(props.reasoningEffort);
const focused = ref(false);
const menuOpen = ref(false);
const capOpen = ref(false);
const optionsOpen = ref(false);
const inputEl = ref<HTMLTextAreaElement | null>(null);
const voice = useVoiceInput((t) => { draft.value = draft.value ? draft.value + ' ' + t : t; });

onMounted(() => { void refreshBackgroundTasks(); });
watch(() => props.modelValue, (v) => { if (v !== draft.value) draft.value = v; });
watch(draft, (v) => emit('update:modelValue', v));
watch(() => props.initialPrompt, (v) => { if (v && (!draft.value || draft.value === v)) draft.value = v; });
watch(() => props.reasoningEffort, (v) => { if (v) effort.value = v; });

const canWrite = computed(() => props.sandbox !== 'read-only');
const modelLabel = computed(() => (props.model ? props.model.replace(/（.*$/, '') : '未配置模型'));
const effortLabel = computed(() => (effort.value === 'high' ? '高推理' : effort.value === 'low' ? '快速' : '均衡'));
const quickMode = computed<'slash' | 'at' | null>(() => {
  const t = draft.value;
  if (t.endsWith('/')) return 'slash';
  if (t.endsWith('@')) return 'at';
  return null;
});
const quickItems = computed(() => (quickMode.value === 'slash' ? SLASH_COMMANDS : quickMode.value === 'at' ? AT_ITEMS : []));

function applyQuick(item: QuickInsertItem): void {
  draft.value = draft.value.slice(0, -1) + item.insert;
  inputEl.value?.focus();
}
function toggleMenu(): void { menuOpen.value = !menuOpen.value; if (!menuOpen.value) { capOpen.value = false; optionsOpen.value = false; } }
function openOptions(): void { menuOpen.value = true; optionsOpen.value = true; }
function toggleTeam(): void { chatOptions.team = !chatOptions.team; }
function toggleSandbox(): void { emit('update:sandbox', canWrite.value ? 'read-only' : 'workspace-write'); }
function cycleEffort(): void {
  effort.value = effort.value === 'medium' ? 'high' : effort.value === 'high' ? 'low' : 'medium';
  emit('update:reasoningEffort', effort.value);
}
function send(): void {
  const value = draft.value.trim();
  if (!value || props.busy) return;
  emit('submit', { prompt: value, sandbox: props.sandbox, reasoningEffort: effort.value });
  draft.value = '';
  focused.value = false;
  menuOpen.value = false;
  window.setTimeout(() => { void refreshBackgroundTasks(); }, 600);
}
function fill(text: string): void { draft.value = text; inputEl.value?.focus(); }
defineExpose({ fill });
</script>

<style scoped src="./agent-composer.css"></style>
