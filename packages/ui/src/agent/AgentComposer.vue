<!--
  融合输入器（对标图1悬浮磨砂输入条 + 图2功能胶囊）：
  支持 / 快捷指令、@ 上下文引入、推理强度（低/中/高）、语音输入、知识库/工作区配置与 + 更多设置。
-->
<template>
  <div ref="composerEl" class="composer">
    <div class="composer__box" :class="{ 'is-focus': focused, 'is-busy': busy }">
      <ComposerSlashMenu v-if="quickMode && quickItems.length" :mode="quickMode" :items="quickItems" :active="quickIndex" @pick="applyQuick" />
      <ComposerQueueChips :items="queue" @drop="drop" @clear="clearQueue" />
      <textarea
        ref="inputEl"
        v-model="draft"
        class="composer__input"
        rows="2"
        :placeholder="placeholder"
        @focus="focused = true"
        @blur="focused = false"
        @keydown="onKeydown"
      />
      <div class="composer__tools">
        <button type="button" class="tool" :class="{ 'is-on': menuOpen }" :title="menuOpen ? '收起设置' : '更多设置：分组、权限、工作空间、能力'" @click="toggleMenu">
          <AppIcon name="plus" :size="15" />
        </button>
        <div class="mode" role="group" aria-label="执行模式">
          <button
            v-for="item in EXEC_MODES"
            :key="item.value"
            type="button"
            class="mode__item"
            :class="{ 'is-on': execMode === item.value }"
            :title="item.hint"
            @click="setExecMode(item.value)"
          >{{ item.label }}</button>
        </div>
        <button type="button" class="tool tool--chip" :class="{ 'is-on': chatOptions.team }" title="切换专家团协同" @click="toggleTeam">
          <AppIcon name="zap" :size="13" />
          <span>{{ chatOptions.team ? '专家团协同' : '单智能体' }}</span>
        </button>
        <button type="button" class="tool tool--chip" :class="{ 'is-on': chatOptions.webSearch }"
          :title="chatOptions.webSearch ? '联网搜索已开启：回答可引用外部公开信息' : '开启联网搜索：允许本轮检索公开网页'"
          @click="setWebSearch(!chatOptions.webSearch)">
          <AppIcon name="globe" :size="13" />
          <span>联网搜索</span>
        </button>
        <span class="spacer" />
        <ModelPicker :model="model" @select="onModelSelect" />
        <button v-if="voice.supported" type="button" class="tool" :class="{ 'is-on': voice.listening.value }" title="语音输入" @click="voice.toggle()">
          <AppIcon name="mic" :size="15" />
        </button>
        <button type="button" class="send" :disabled="!draft.trim()" :title="busy ? '运行中：回车先排队，本轮结束自动发送' : '发送（Ctrl+Enter）'" @click="send">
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
      <button
        v-if="$slots.options"
        type="button"
        class="meta meta--btn"
        :class="{ 'is-on': menuOpen && optionsOpen }"
        :aria-expanded="menuOpen && optionsOpen"
        :title="menuOpen && optionsOpen ? '收起检索范围' : '设置检索范围'"
        @click="openOptions"
      >
        <AppIcon name="book" :size="12" /> {{ optionsLabel }}
        <AppIcon :name="menuOpen && optionsOpen ? 'chevronDown' : 'chevronRight'" :size="12" />
      </button>
      <!-- 工作空间放在输入框左下方：点一下直接弹本机目录选择，选完就是当前空间 -->
      <button
        type="button"
        class="meta meta--btn"
        :title="workspacePath ? '工作空间：' + workspacePath + '（点击切换到别的本地文件夹）' : '还没有连接工作空间，点击选择本地文件夹'"
        @click="pickerOpen = true"
      >
        <AppIcon name="folder" :size="12" />
        {{ workspacePath ? '工作空间：' + workspaceName : '连接工作空间' }}
      </button>
      <span v-if="progress" class="meta meta--static">任务进程 {{ progress.done }}/{{ progress.total }}</span>
      <span class="meta meta--right">Enter 发送 · Shift+Enter 换行</span>
    </div>
    <WorkspacePicker :open="pickerOpen" :current="workspacePath" :show-reset="workspaceBound" @close="onWorkspacePicked" />
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { CapabilityCatalog, ReasoningEffort } from '@superedu/sdk';
import type { ExecMode } from './chat-options.ts';
import AppIcon from '../primitives/AppIcon.vue';
import ModelPicker from './ModelPicker.vue';
import AgentCapabilityPanel from './AgentCapabilityPanel.vue';
import AgentComposerWorkspace from './AgentComposerWorkspace.vue';
import ComposerSlashMenu from './ComposerSlashMenu.vue';
import ComposerQueueChips from './ComposerQueueChips.vue';
import { useComposerQueue } from './useComposerQueue.ts';
import WorkspacePicker from './WorkspacePicker.vue';
import { baseName, chatOptions, refreshWorkspace, setWebSearch } from './chat-options.ts';
import { rememberSpace } from './workspace-spaces.ts';
import { useVoiceInput } from './useVoiceInput.ts';
import { parseQuickDraft, type QuickInsertItem } from './slash-items.ts';
import type { MindAgentId } from './agent-mind.ts';

const props = withDefaults(defineProps<{
  modelValue?: string;
  placeholder?: string;
  model?: string;
  mode?: ExecMode;
  workspace?: string;
  sandbox?: 'read-only' | 'workspace-write';
  reasoningEffort?: ReasoningEffort;
  busy?: boolean;
  optionsLabel?: string;
  initialPrompt?: string;
  catalog?: CapabilityCatalog | null;
  catalogError?: string;
  progress?: { done: number; total: number } | null;
  /** 哪个 Agent 在说话：斜杠列表要按它读技能库/工作流库 */
  agentId?: MindAgentId;
}>(), {
  modelValue: '',
  placeholder: '发消息或输入 / 快捷指令、@ 引入知识库与文件…',
  model: '',
  mode: undefined,
  workspace: '',
  sandbox: 'workspace-write',
  reasoningEffort: 'medium',
  busy: false,
  optionsLabel: '检索范围',
  initialPrompt: '',
  catalog: null,
  catalogError: '',
  progress: null,
  agentId: undefined,
});

const emit = defineEmits<{
  'update:modelValue': [value: string];
  submit: [payload: { prompt: string; sandbox: 'read-only' | 'workspace-write'; reasoningEffort: ReasoningEffort }];
  'update:sandbox': [mode: 'read-only' | 'workspace-write'];
  'update:reasoningEffort': [effort: ReasoningEffort];
  'select-model': [payload: { providerId: string; model: string }];
  'update:mode': [mode: ExecMode];
  /** 选中 /skill-create 或 /skill-workflow：请求打开对话式构建器 */
  'open-builder': [mode: 'skill' | 'workflow'];
}>();

/** 执行模式只保留两档：全部权限（auto，除危险操作外不打断）／自动（semi，计划先确认一次，执行全自动） */
const EXEC_MODES: Array<{ value: ExecMode; label: string; hint: string }> = [
  { value: 'auto', label: '全部权限', hint: '除危险操作外不再打断你' },
  { value: 'semi', label: '自动', hint: '计划先确认，执行过程自动完成' },
];
const normalizeMode = (mode: ExecMode | undefined): ExecMode => (mode === 'auto' ? 'auto' : 'semi');
// 没传 mode 时跟共享选项保持一致（默认全部权限 auto），别把界面钉死在「自动」而实际提交另一档
const execMode = ref<ExecMode>(normalizeMode(props.mode ?? chatOptions.execMode));
function setExecMode(next: ExecMode): void {
  const mode = normalizeMode(next);
  if (execMode.value === mode) return;
  execMode.value = mode;
  emit('update:mode', mode); emit('update:sandbox', 'workspace-write');
  // 写入共享对话选项并持久化：submitOptions() 提交带 execMode；选 auto 不应被刷新重置回 semi 再逐步点确认
  chatOptions.execMode = mode;
  try { localStorage.setItem('superedu:exec-mode', mode); } catch { /* noop */ }
}
watch(() => props.mode, (next) => { if (next === undefined) return; const mode = normalizeMode(next); if (mode !== execMode.value) execMode.value = mode; });

const pickedModel = ref('');
function onModelSelect(payload: { providerId: string; model: string }): void {
  pickedModel.value = payload.model;
  emit('select-model', payload);
}

const draft = ref(props.modelValue || props.initialPrompt);
const focused = ref(false);
const menuOpen = ref(false);
const capOpen = ref(false);
const optionsOpen = ref(false);
const pickerOpen = ref(false);
const composerEl = ref<HTMLElement | null>(null);
const inputEl = ref<HTMLTextAreaElement | null>(null);
const voice = useVoiceInput((t) => { draft.value = draft.value ? draft.value + ' ' + t : t; });
/** 以服务端当前绑定为准：页面传进来的 workspace 只是首屏快照，切换空间后不会自己变 */
const workspacePath = computed(() => chatOptions.workspace || props.workspace || '');
const workspaceName = computed(() => baseName(workspacePath.value || ''));
const workspaceBound = computed(() => chatOptions.workspaceBound);

/** 点空白处收起设置面板：面板自己不会吃掉点击，用户点到正文就该收 */
function onDocDown(event: MouseEvent): void {
  if (!menuOpen.value) return;
  const el = composerEl.value;
  if (el && event.target instanceof Node && el.contains(event.target)) return;
  menuOpen.value = false;
  capOpen.value = false;
  optionsOpen.value = false;
}

/** 选完目录：记进本机空间列表并成为当前空间；恢复默认时只刷新不记录 */
async function onWorkspacePicked(): Promise<void> {
  pickerOpen.value = false;
  await refreshWorkspace();
  if (chatOptions.workspaceBound && chatOptions.workspace) rememberSpace(chatOptions.workspace);
}

onMounted(() => { document.addEventListener('mousedown', onDocDown); window.addEventListener('superedu:fill-prompt', onFillPrompt); });
onBeforeUnmount(() => { document.removeEventListener('mousedown', onDocDown); window.removeEventListener('superedu:fill-prompt', onFillPrompt); });
function onFillPrompt(ev: Event): void { const t = (ev as CustomEvent<string>).detail; if (t) fill(t); }
watch(() => props.modelValue, (v) => { if (v !== draft.value) draft.value = v; });
watch(draft, (v) => emit('update:modelValue', v));
watch(() => props.initialPrompt, (v) => { if (v && (!draft.value || draft.value === v)) draft.value = v; });

const canWrite = computed(() => props.sandbox !== 'read-only');
/** 运行中按发送＝排队，本轮结束自动按序发出；新对话清空队列 */
const { queue, enqueue, drop, clearQueue } = useComposerQueue(
  computed(() => props.busy), draft,
  (prompt) => emit('submit', { prompt, sandbox: props.sandbox, reasoningEffort: props.reasoningEffort }));
const quickIndex = ref(0);
const quick = computed(() => parseQuickDraft(draft.value, props.agentId));
const quickMode = computed(() => quick.value.mode);
const quickItems = computed(() => quick.value.items);
watch(quickItems, () => { quickIndex.value = 0; });

function moveQuick(step: number): void {
  const len = quickItems.value.length;
  if (!len) return;
  quickIndex.value = (quickIndex.value + step + len) % len;
}
/** 菜单开着时 ↑↓ 选、Enter 确认；Ctrl/Cmd+Enter 始终是发送 */
function onKeydown(ev: KeyboardEvent): void {
  if (ev.isComposing) return;
  if (quickMode.value && quickItems.value.length) {
    if (quickAction(ev)) { ev.preventDefault(); return; }
  }
  if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); send(); return; }
  // 普通回车 = 发送（对话输入的主流习惯）；Shift+Enter = 换行
  if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); send(); }
}
/** 快捷菜单按键处理，命中返回 true（调用方已 preventDefault） */
function quickAction(ev: KeyboardEvent): boolean {
  const act: Record<string, () => void> = { ArrowUp: () => moveQuick(-1), ArrowDown: () => moveQuick(1), Enter: pickQuick, Escape: () => { quickIndex.value = 0; } };
  const fn = act[ev.key];
  if (fn) { fn(); return true; }
  return false;
}
function pickQuick(): void {
  const item = quickItems.value[Math.min(quickIndex.value, quickItems.value.length - 1)];
  if (item) applyQuick(item);
}
function applyQuick(item: QuickInsertItem): void {
  if (item.trigger === '/skill-create' || item.trigger === '/skill-workflow') {
    draft.value = draft.value.replace(/(?:^|\s)\/\S*$/, '');
    emit('open-builder', item.trigger === '/skill-create' ? 'skill' : 'workflow');
    return;
  }
  const cleaned = draft.value.endsWith('@') ? draft.value.slice(0, -1) : draft.value.replace(/(?:^|\s)\/\S*$/, ' ');
  draft.value = cleaned + item.insert;
  inputEl.value?.focus();
}
function toggleMenu(): void { menuOpen.value = !menuOpen.value; if (!menuOpen.value) { capOpen.value = false; optionsOpen.value = false; } }
/** 检索范围这个胶囊要点得开也点得收：再点一次就是收起整块设置面板 */
function openOptions(): void {
  if (menuOpen.value && optionsOpen.value) {
    menuOpen.value = false;
    optionsOpen.value = false;
    return;
  }
  menuOpen.value = true;
  optionsOpen.value = true;
}
function toggleTeam(): void { chatOptions.team = !chatOptions.team; }
function send(): void {
  const value = draft.value.trim();
  if (!value) return;
  if (props.busy) { enqueue(); return; }
  // 不在这里清空草稿：提交可能失败（后端没起、模型不可用），清了就等于把用户写的东西弄丢。
  // 父组件在确认提交成功后调用 clear() 收走草稿。
  // 不再在输入区暴露推理强度：沿用上层传入的默认值，接口字段保留兼容
  emit('submit', { prompt: value, sandbox: props.sandbox, reasoningEffort: props.reasoningEffort });
  focused.value = false;
  menuOpen.value = false;
}
function fill(text: string): void { draft.value = text; inputEl.value?.focus(); }
/** 提交成功后由父组件调用：这时才把输入框收干净 */
function clear(): void { draft.value = ''; }
defineExpose({ fill, clear });
</script>

<style scoped src="./agent-composer.css"></style>
