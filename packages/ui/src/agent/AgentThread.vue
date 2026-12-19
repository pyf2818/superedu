<!--
  对话流：一段可顺着读的执行记录（对齐成熟 Agent 产品的输出节奏）。
  只做编排：计划交给 PlanSteps（步骤卡），工具调用交给 ToolTrace（默认收成一行摘要），
  正文交给 TurnBody（Markdown 排版 + 关键词着色 + 动作条）；思考/证据/产物等轻量行留在这里。
-->
<template>
  <div class="thread">
    <template v-for="row in displayRows" :key="row.key">
      <!-- 你说的话：靠右的气泡，和 Agent 的正文左右分开 -->
      <section v-if="row.kind === 'user'" class="turn turn--user">
        <p class="bubble">{{ row.text }}</p>
      </section>

      <!-- 执行过程：ToolTrace 默认收成一行摘要，执行中/点开才看逐轮明细 -->
      <section v-else-if="row.kind === 'flow'" class="turn turn--flow">
        <ToolTrace :tools="row.tools" :running="row.running" />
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

      <!-- 计划：PlanSteps 一行进度摘要 + 展开后的有序步骤卡 -->
      <section v-else-if="row.kind === 'plan'" class="turn turn--plan">
        <PlanSteps :steps="row.steps" :done="row.done" :active="row.active" />
      </section>

      <!-- 团队：一行摘要，点开看每个成员接了哪一步、现在做到哪 -->
      <section v-else-if="row.kind === 'team'" class="turn turn--team">
        <AgentTeamStrip :members="row.members" />
      </section>

      <!-- Agent 的正文：TurnBody 负责真实 Markdown 渲染、关键词着色与底部动作条 -->
      <section v-else-if="row.kind === 'assistant'" class="turn turn--agent">
        <TurnBody
          :text="row.text"
          :streaming="row.streaming"
          :tokens="row.tokens"
          :actions="props.actions"
          @retry="emit('retry')"
          @save-material="(text) => emit('save-material', text)"
          @branch="(text) => emit('branch', text)"
          @to-studio="(text) => emit('to-studio', text)"
        />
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
import PlanSteps from './PlanSteps.vue';
import ToolTrace from './ToolTrace.vue';
import TurnBody from './TurnBody.vue';
import { projectTranscript, type TranscriptInput, type TranscriptRow } from './transcript.ts';
import { groupFlows } from './thread-rows.ts';
import { artifactIcon } from './tool-labels.ts';

const props = withDefaults(defineProps<{
  input: TranscriptInput;
  busy?: boolean;
  /** 宿主把「引用[1]」接到右侧栏查看：给了就在对话里点击证据标题时打开右侧栏 */
  citeOpensPanel?: boolean;
  /** 正文动作条开放哪些动作（复制恒在）：宿主实现了哪个就传哪个，避免出现点了没反应的死按钮 */
  actions?: Array<'retry' | 'save' | 'branch' | 'studio'>;
}>(), { busy: false, citeOpensPanel: false, actions: () => [] });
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
const openNotes = reactive(new Set<string>());
/** 点开的引用依据：弹窗看知识库原文全文 */
const citePreview = ref<Citation | null>(null);

// 新会话 / 清空输入时把展开态一并复位，避免上一轮展开的内容带到下一轮
watch(() => props.input.status === 'created' || (!props.input.events.length && !props.input.output.length), (empty) => {
  if (!empty) return;
  openNotes.clear();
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

function toggleNote(key: string): void {
  if (openNotes.has(key)) openNotes.delete(key);
  else openNotes.add(key);
}
function oneLine(text: string): string {
  const clean = text.replace(/[#*`>]/g, '').replace(/\s+/g, ' ').trim();
  return clean.length > 46 ? clean.slice(0, 46) + '…' : clean;
}
</script>

<style scoped src="./agent-thread.css"></style>
