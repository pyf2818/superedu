<!--
  对话流：一段可顺着读的执行记录（对齐成熟 Agent 产品的输出节奏）。
  工具调用按「第 N 轮」分组、一行一条原地更新状态；跑完自动收纳成「收起过程」；
  思考过程单独一行可回看；正文满宽排版，底部一排动作 + tokens 徽标。
-->
<template>
  <div class="thread">
    <template v-for="row in displayRows" :key="row.key">
      <!-- 你说的话：靠右的气泡，和 Agent 的正文左右分开 -->
      <section v-if="row.kind === 'user'" class="turn turn--user">
        <p class="bubble">{{ row.text }}</p>
      </section>

      <!-- 执行过程：按轮分组，运行中展开，结束后自动收纳成「收起过程」一行 -->
      <section v-else-if="row.kind === 'flow'" class="turn turn--flow">
        <button
          v-if="!row.running && isFlowOpen(row)"
          type="button"
          class="fold"
          @click="toggleFlow(row)"
        >
          <AppIcon class="flip" name="chevronDown" :size="12" />
          <span>收起过程</span>
        </button>
        <div v-if="isFlowOpen(row)" class="flow__rounds">
          <div v-for="grp in roundGroups(row)" :key="grp.round" class="flow__round">
            <span class="flow__round-tag">第 {{ grp.round }} 轮</span>
            <span v-if="grp.parallel > 1" class="flow__round-sub">{{ grp.parallel }} 路并行</span>
            <div class="flow__round-tools">
              <div v-for="tool in grp.tools" :key="tool.key" class="tool" :class="'tool--' + tool.status">
                <span class="tool__mark" aria-hidden="true">
                  <AppIcon v-if="tool.status === 'ok'" name="check" :size="13" />
                  <AppIcon v-else-if="tool.status === 'error'" name="close" :size="13" />
                  <span v-else class="tool__spin" />
                </span>
                <span class="tool__icon" aria-hidden="true"><AppIcon :name="toolIcon(tool.name)" :size="13" /></span>
                <span class="tool__name">{{ toolLabel(tool.name) }}</span>
                <span v-if="tool.arg" class="tool__arg">{{ tool.arg }}</span>
                <span v-if="isRisky(tool.risk)" class="tool__risk">{{ tool.risk }}</span>
                <span v-if="tool.latencyMs !== undefined && tool.status !== 'running'" class="tool__ms">{{ tool.latencyMs }}ms</span>
                <span v-if="tool.digest" class="tool__expand" title="查看结果摘要" @click.stop="toggleTool(tool.key)">
                  <AppIcon :class="openTools.has(tool.key) ? 'flip' : 'rot'" name="chevronDown" :size="12" />
                </span>
                <span v-if="tool.status === 'running'" class="tool__state">执行中…</span>
              </div>
              <p v-for="tool in grp.tools" v-show="openTools.has(tool.key) && tool.digest" :key="tool.key + '-out'" class="tool__out">⎿ {{ tool.digest }}</p>
            </div>
          </div>
        </div>
        <button v-else type="button" class="fold fold--closed" @click="toggleFlow(row)">
          <AppIcon name="chevronDown" :size="12" />
          <span>展开过程</span>
          <span class="fold__meta">{{ flowSummary(row) }}</span>
        </button>
      </section>

      <!-- 思考过程：单独一行，点开回看这一步的正文草稿（流式时即当前输出） -->
      <section v-else-if="row.kind === 'think'" class="turn turn--think">
        <button type="button" class="thinkline" @click="toggleNote(row.key)">
          <AppIcon :name="openNotes.has(row.key) ? 'chevronDown' : 'chevronRight'" :size="12" />
          <span class="thinkline__title">思考过程</span>
          <span v-if="!openNotes.has(row.key)" class="thinkline__peek">{{ oneLine(row.text) }}</span>
          <span class="thinkline__back">{{ openNotes.has(row.key) ? '收起' : '回看' }}</span>
        </button>
        <div v-if="openNotes.has(row.key)" class="thinkline__body">
          <MarkdownBody :text="row.text" />
        </div>
      </section>

      <!-- 计划：一行摘要，点开看步骤 -->
      <section v-else-if="row.kind === 'plan'" class="turn turn--plan">
        <button type="button" class="plan" :class="{ 'plan--open': openPlans.has(row.key) }" @click="togglePlan(row.key)">
          <span class="plan__bar"><i :style="{ width: Math.round((row.done / Math.max(1, row.total)) * 100) + '%' }" /></span>
          <span class="plan__text">{{ row.done }}/{{ row.total }} 步{{ row.active ? ' · ' + row.active : '' }}</span>
          <AppIcon :name="openPlans.has(row.key) ? 'chevronDown' : 'chevronRight'" :size="13" />
        </button>
        <ol v-if="openPlans.has(row.key)" class="plan__steps">
          <li v-for="step in row.steps" :key="step.id" :class="'step step--' + step.status">
            <span class="step__mark">{{ step.status === 'done' ? '✓' : step.status === 'doing' ? '›' : step.status === 'blocked' ? '!' : '·' }}</span>
            <span class="step__title">{{ step.title }}</span>
            <span class="step__accept">{{ step.acceptance }}</span>
          </li>
        </ol>
      </section>

      <!-- 团队：一行摘要，点开看每个成员接了哪一步、现在做到哪 -->
      <section v-else-if="row.kind === 'team'" class="turn turn--team">
        <AgentTeamStrip :members="row.members" />
      </section>

      <!-- Agent 的正文：Markdown 真实渲染，底部动作条 + tokens -->
      <section v-else-if="row.kind === 'assistant'" class="turn turn--agent">
        <div class="turn__body">
          <MarkdownBody :text="row.text" />
          <span v-if="row.streaming" class="caret" aria-hidden="true" />
          <div v-if="!row.streaming && row.text" class="turn__acts">
            <button type="button" class="act" title="复制正文" @click="copyText(row.text, row.key)">
              <AppIcon :name="copiedKey === row.key ? 'check' : 'copy'" :size="13" />
            </button>
            <button v-if="wants('retry')" type="button" class="act" title="按原提问重新跑一轮" @click="emit('retry')">
              <AppIcon name="history" :size="13" />
              <span>重试</span>
            </button>
            <button v-if="wants('save')" type="button" class="act" title="存为素材（写入资料库）" @click="emit('save-material', row.text)">
              <AppIcon name="bookmark" :size="13" />
              <span>存为素材</span>
            </button>
            <button v-if="wants('branch')" type="button" class="act" title="带着这段结论开新对话继续问" @click="emit('branch', row.text)">
              <AppIcon name="link" :size="13" />
              <span>分支</span>
            </button>
            <button v-if="wants('studio')" type="button" class="act title-act" title="把正文送进创作台继续加工" @click="emit('to-studio', row.text)">
              <AppIcon name="doc" :size="13" />
              <span>送进创作台</span>
            </button>
            <span v-if="row.tokens" class="acts__tokens">{{ tokenLabel(row.tokens) }} tokens</span>
          </div>
        </div>
      </section>

      <!-- 证据：不铺卡片，只说命中了几条，点开列出；点标题打开右侧栏（或行内展开片段）预览 -->
      <section v-else-if="row.kind === 'citation'" class="turn turn--note">
        <button type="button" class="note" @click="toggleNote(row.key)">
          <AppIcon name="book" :size="13" />
          <span>引用 {{ row.sources.length }} 条证据</span>
          <AppIcon :name="openNotes.has(row.key) ? 'chevronDown' : 'chevronRight'" :size="12" />
        </button>
        <ul v-if="openNotes.has(row.key)" class="cites">
          <li v-for="(src, i) in row.sources" :key="i" class="cites__item">
            <button type="button" class="cites__t" :title="'预览依据：' + src.docTitle" @click="onCite(row.key, i)">
              <span class="cites__i">[{{ i + 1 }}]</span>
              <span class="cites__title">{{ src.docTitle }}</span>
            </button>
          </li>
        </ul>
      </section>

      <!-- 产物：一行，能预览/下载，不再单独占一栏 -->
      <section v-else-if="row.kind === 'artifact'" class="turn turn--artifact">
        <div class="art">
          <span class="art__icon"><AppIcon :name="artifactIcon(row.artifact.type)" :size="15" /></span>
          <span class="art__title">{{ row.artifact.title }}</span>
          <span class="art__type">{{ row.artifact.type }} · v{{ row.artifact.version }}</span>
          <span class="art__acts">
            <button type="button" :disabled="row.artifact.status === 'generating'" @click="emit('preview', row.artifact)">预览</button>
            <button type="button" @click="emit('download', row.artifact)">下载</button>
          </span>
        </div>
      </section>

      <!-- 选择题：模型在 AskUserQuestion 上挂起，点选项即作答 -->
      <section v-else-if="row.kind === 'question'" class="turn turn--question">
        <AgentQuestionCard :task-id="row.taskId" :questions="row.questions" />
      </section>

      <section v-else-if="row.kind === 'notice'" class="turn turn--notice">
        <p class="notice">{{ row.text }}</p>
      </section>

      <details v-else-if="row.kind === 'raw'" class="turn turn--raw">
        <summary>模型原始输出（含工具日志，点开查看）</summary>
        <pre class="raw">{{ row.text }}</pre>
      </details>

      <section v-else class="turn turn--error">
        <p class="err">{{ row.text }}</p>
      </section>
    </template>
    <!-- 正在跑但没有增量输出时，给一条明确的「在动」提示，避免界面看起来卡住 -->
    <div v-if="props.busy && !streamingTail" class="turn turn--thinking" aria-live="polite">
      <span class="think">
        <i /><i /><i />
      </span>
      <span class="think__text">{{ props.input.stage || '正在思考并执行…' }}</span>
    </div>
    <CitationPreview v-if="citePreview" :source="citePreview" @close="citePreview = null" />
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import type { ArtifactRef, Citation } from '@superedu/sdk';
import AppIcon from '../primitives/AppIcon.vue';
import AgentTeamStrip from './AgentTeamStrip.vue';
import AgentQuestionCard from './AgentQuestionCard.vue';
import MarkdownBody from './MarkdownBody.vue';
import CitationPreview from './CitationPreview.vue';
import { projectTranscript, type TranscriptInput, type TranscriptRow } from './transcript.ts';
import { groupFlows, roundGroups, type FlowRow } from './thread-rows.ts';
import { artifactIcon, toolIcon, toolLabel } from './tool-labels.ts';

const props = withDefaults(defineProps<{
  input: TranscriptInput;
  busy?: boolean;
  /** 宿主把「引用[1]」接到右侧栏查看：给了就在对话里点击证据标题时打开右侧栏 */
  citeOpensPanel?: boolean;
  /** 正文动作条开放哪些动作（复制恒在）：宿主实现了哪个就传哪个，避免出现点了没反应的死按钮 */
  actions?: Array<'retry' | 'save' | 'branch' | 'studio'>;
}>(), { busy: false, citeOpensPanel: false, actions: () => [] });
const wants = (name: string): boolean => props.actions.includes(name as 'retry');
const emit = defineEmits<{
  preview: [artifact: ArtifactRef];
  download: [artifact: ArtifactRef];
  citation: [source: Citation];
  /** 底部动作条：正文复制外的四个动作由宿主落地 */
  'save-material': [text: string];
  'to-studio': [text: string];
  branch: [text: string];
  retry: [];
}>();

const rows = computed<TranscriptRow[]>(() => projectTranscript(props.input));

const displayRows = computed(() => groupFlows(rows.value));
/** 末尾已经在流式输出时不再叠「思考中」，否则两条提示会打架 */
const streamingTail = computed(() => {
  const last = rows.value[rows.value.length - 1];
  return Boolean(last && last.kind === 'assistant' && last.streaming);
});
const openPlans = reactive(new Set<string>());
const openNotes = reactive(new Set<string>());
const openFlows = reactive(new Map<string, boolean>());
const openTools = reactive(new Set<string>());
const copiedKey = ref('');
/** 点开的引用依据：弹窗看知识库原文全文 */
const citePreview = ref<Citation | null>(null);

/** 风险标签只提示需要留意的等级：L0-L2 不占位置，减少每行重复噪声 */
function isRisky(risk: string): boolean {
  return risk === 'L3' || risk === 'L4';
}

function copyText(text: string, key: string): void {
  const done = (): void => {
    copiedKey.value = key;
    window.setTimeout(() => { if (copiedKey.value === key) copiedKey.value = ''; }, 1500);
  };
  const fail = (): void => { ; };
  try {
    const pending = navigator.clipboard?.writeText(text);
    if (pending && typeof pending.then === 'function') pending.then(done).catch(fail);
    else done();
  } catch { /* noop */ }
}

// 新会话 / 清空输入时把展开态一并复位，避免上一轮展开的步骤带到下一轮
watch(() => props.input.status === 'created' || (!props.input.events.length && !props.input.output.length), (empty) => {
  if (!empty) return;
  openPlans.clear();
  openNotes.clear();
  openFlows.clear();
  openTools.clear();
  citePreview.value = null;
});

/** 点证据标题：弹窗预览知识库原文全文；宿主接了右侧栏的，同步定位到这条 */
function onCite(noteKey: string, index: number): void {
  const note = rows.value.find((row) => row.key === noteKey);
  const src = note && note.kind === 'citation' ? note.sources[index] : undefined;
  if (!src) return;
  citePreview.value = src;
  if (props.citeOpensPanel) emit('citation', src);
}

function isFlowOpen(flow: FlowRow): boolean {
  const remembered = openFlows.get(flow.key);
  if (remembered !== undefined) return remembered;
  // 执行中（或任务最后一段还在跑）默认展开，跑完自动收纳成「收起过程」可点回
  return flow.running || (props.busy && flow.tail);
}
function toggleFlow(flow: FlowRow): void {
  openFlows.set(flow.key, !isFlowOpen(flow));
}
function flowSummary(flow: FlowRow): string {
  const failed = flow.tools.filter((t) => t.status === 'error').length;
  return flow.tools.length + ' 步 · ' + (failed ? failed + ' 步失败' : '全部完成');
}

function togglePlan(key: string): void {
  if (openPlans.has(key)) openPlans.delete(key);
  else openPlans.add(key);
}
function toggleNote(key: string): void {
  if (openNotes.has(key)) openNotes.delete(key);
  else openNotes.add(key);
}
function toggleTool(key: string): void {
  if (openTools.has(key)) openTools.delete(key);
  else openTools.add(key);
}
function oneLine(text: string): string {
  const clean = text.replace(/[#*`>]/g, '').replace(/\s+/g, ' ').trim();
  return clean.length > 46 ? clean.slice(0, 46) + '…' : clean;
}
function tokenLabel(tokens: number): string {
  return tokens >= 10000 ? (tokens / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(tokens);
}
</script>

<style scoped src="./agent-thread.css"></style>
