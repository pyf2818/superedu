<!-- 对话流：一段可顺着读的执行记录。工具调用是一行（原地更新状态），结果挂在 ⎿ 下，产物内联 -->
<template>
  <div class="thread">
    <template v-for="row in rows" :key="row.key">
      <!-- 你说的话：一条对比色行，不套气泡 -->
      <section v-if="row.kind === 'user'" class="turn turn--user">
        <p class="turn__text">{{ row.text }}</p>
      </section>

      <!-- Agent 的正文：磨砂玻璃对话容器 + 底部操作栏（复制/追问） -->
      <section v-else-if="row.kind === 'assistant'" class="turn turn--agent">
        <span class="turn__dot" aria-hidden="true" />
        <div class="turn__body">
          <template v-for="(line, i) in lines(row.text)" :key="i">
            <h4 v-if="line.kind === 'h'" class="md__h">{{ line.text }}</h4>
            <p v-else-if="line.kind === 'li'" class="md__li">{{ line.text }}</p>
            <p v-else class="md__p">{{ line.text }}</p>
          </template>
          <span v-if="row.streaming" class="caret" aria-hidden="true" />
          <div v-if="!row.streaming && row.text" class="turn__acts">
            <button type="button" class="act" title="复制正文" @click="copyText(row.text, row.key)">
              <AppIcon :name="copiedKey === row.key ? 'check' : 'copy'" :size="12" />
              <span>{{ copiedKey === row.key ? '已复制' : '复制' }}</span>
            </button>
          </div>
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

      <!-- 工具：一行，展开才看参数与原文结果 -->
      <section v-else-if="row.kind === 'tool'" class="turn turn--tool">
        <button type="button" class="tool" :class="'tool--' + row.status" @click="toggleTool(row.key)">
          <span class="tool__dot" />
          <span class="tool__name">{{ row.name }}</span>
          <span v-if="row.arg" class="tool__arg">{{ row.arg }}</span>
          <span v-if="row.risk" class="tool__risk">{{ row.risk }}</span>
          <span class="tool__state">{{ row.status === 'running' ? '执行中' : row.status === 'ok' ? '完成' : '失败' }}</span>
        </button>
        <p v-if="row.digest" class="tool__out" @click="toggleTool(row.key)">⎿ {{ row.digest }}</p>
        <p v-if="openTools.has(row.key) && row.latencyMs !== undefined" class="tool__meta">{{ row.latencyMs }} ms</p>
      </section>

      <!-- 证据：不铺卡片，只说命中了几条，点开列出 -->
      <section v-else-if="row.kind === 'citation'" class="turn turn--note">
        <button type="button" class="note" @click="toggleNote(row.key)">
          <AppIcon name="book" :size="13" />
          <span>引用 {{ row.sources.length }} 条证据</span>
          <AppIcon :name="openNotes.has(row.key) ? 'chevronDown' : 'chevronRight'" :size="12" />
        </button>
        <ul v-if="openNotes.has(row.key)" class="cites">
          <li v-for="(src, i) in row.sources" :key="i">
            <span class="cites__i">[{{ i + 1 }}]</span>
            <span class="cites__t">{{ src.docTitle }}</span>
            <span class="cites__s">{{ src.snippet }}</span>
          </li>
        </ul>
      </section>

      <!-- 产物：一行，能预览/下载，不再单独占一栏 -->
      <section v-else-if="row.kind === 'artifact'" class="turn turn--artifact">
        <div class="art">
          <span class="art__icon"><AppIcon :name="iconOf(row.artifact.type)" :size="15" /></span>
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
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import type { ArtifactRef } from '@superedu/sdk';
import type { IconName } from '../icons/icon-paths.ts';
import AppIcon from '../primitives/AppIcon.vue';
import AgentTeamStrip from './AgentTeamStrip.vue';
import AgentQuestionCard from './AgentQuestionCard.vue';
import { projectTranscript, type TranscriptInput, type TranscriptRow } from './transcript.ts';

const props = defineProps<{ input: TranscriptInput }>();
const emit = defineEmits<{ preview: [artifact: ArtifactRef]; download: [artifact: ArtifactRef] }>();

const rows = computed<TranscriptRow[]>(() => projectTranscript(props.input));

const openTools = reactive(new Set<string>());
const openPlans = reactive(new Set<string>());
const openNotes = reactive(new Set<string>());
const copiedKey = ref('');

function copyText(text: string, key: string): void {
  try {
    void navigator.clipboard?.writeText(text);
    copiedKey.value = key;
    window.setTimeout(() => { if (copiedKey.value === key) copiedKey.value = ''; }, 1500);
  } catch { /* noop */ }
}

function toggleTool(key: string): void {
  if (openTools.has(key)) openTools.delete(key);
  else openTools.add(key);
}
function togglePlan(key: string): void {
  if (openPlans.has(key)) openPlans.delete(key);
  else openPlans.add(key);
}
function toggleNote(key: string): void {
  if (openNotes.has(key)) openNotes.delete(key);
  else openNotes.add(key);
}

const ICONS: Record<string, IconName> = {
  'lesson-plan': 'book', courseware: 'monitor', animation: 'play', worksheet: 'clipboard',
  exam: 'clipboard', doc: 'clipboard', sheet: 'chart', slides: 'monitor', chart: 'chart', timeline: 'tasks',
};
function iconOf(type: string): IconName {
  return ICONS[type] ?? 'clipboard';
}

/** 极简 Markdown：标题/列表/段落，不渲染 HTML，模型输出直接当文本 */
interface Line { kind: 'h' | 'li' | 'p'; text: string }
function lines(text: string): Line[] {
  return text.split(/\r?\n/).filter((raw) => raw.trim()).map((raw) => {
    const line = raw.trim();
    if (/^#{1,4}\s/.test(line)) return { kind: 'h', text: line.replace(/^#{1,4}\s*/, '') };
    if (/^[-*·]\s/.test(line)) return { kind: 'li', text: line.replace(/^[-*·]\s*/, '') };
    return { kind: 'p', text: line };
  });
}
</script>

<style scoped src="./agent-thread.css"></style>
