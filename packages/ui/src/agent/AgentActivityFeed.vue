<template>
  <section class="feed">
    <header class="feed__head">
      <h3 class="feed__title">{{ title }}</h3>
      <span class="feed__hint">{{ rows.length }} 条</span>
    </header>
    <p v-if="!rows.length" class="feed__empty">暂无活动，提交任务后这里会实时显示执行轨迹。</p>
    <ol v-else class="feed__list">
      <li v-for="row in rows" :key="row.key" class="row" :class="'row--' + row.kind">
        <span class="row__time">{{ row.time }}</span>
        <span class="row__icon" aria-hidden="true">{{ row.icon }}</span>
        <div class="row__body">
          <p class="row__title">{{ row.title }}</p>
          <p v-if="row.detail" class="row__detail">{{ row.detail }}</p>
        </div>
      </li>
    </ol>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { AgentEvent } from '@superedu/sdk';

const props = withDefaults(defineProps<{ events: AgentEvent[]; title?: string; limit?: number }>(), {
  title: '执行轨迹',
  limit: 40,
});

interface Row { key: string; time: string; icon: string; kind: string; title: string; detail: string }

const ICONS: Record<string, string> = {
  'thinking.hint': '◎',
  'tool.start': '▶',
  'tool.end': '■',
  citation: '❝',
  'artifact.created': '◆',
  'artifact.updated': '◆',
  'plan.updated': '≡',
  'task.started': '▶',
  'task.completed': '✔',
  'task.failed': '✖',
  'budget.warning': '!',
};

function clock(at: number): string {
  const date = new Date(at);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds());
}

const rows = computed<Row[]>(() => {
  const picked = props.events.filter((event) => Boolean(ICONS[event.type]));
  const tail = picked.slice(Math.max(0, picked.length - props.limit));
  const now = Date.now();
  return tail.map((event, i) => {
    const base = { key: event.type + i + now, time: clock(now), icon: ICONS[event.type] ?? '·', kind: event.type.replace('.', '-') };
    if (event.type === 'tool.start') return { ...base, title: '调用工具 ' + event.tool, detail: '[' + event.riskLevel + '] ' + event.argsPreview };
    if (event.type === 'tool.end') return { ...base, title: '工具 ' + event.tool + (event.status === 'ok' ? ' 完成' : ' 失败'), detail: event.resultDigest + '（' + event.latencyMs + ' ms）' };
    if (event.type === 'thinking.hint') return { ...base, title: '正在处理：' + event.stage, detail: '' };
    if (event.type === 'citation') return { ...base, title: '检索到 ' + event.sources.length + ' 条证据', detail: event.sources.map((s) => s.docTitle).join('、') };
    if (event.type === 'artifact.created') return { ...base, title: '产物已生成：' + event.artifact.title, detail: event.artifact.type + ' · ' + event.artifact.status };
    if (event.type === 'artifact.updated') return { ...base, title: '产物校验：' + event.artifact.title + ' → ' + event.artifact.status, detail: '' };
    if (event.type === 'plan.updated') return { ...base, title: '计划更新（' + event.steps.filter((s) => s.status === 'done').length + '/' + event.steps.length + ' 步完成）', detail: '' };
    if (event.type === 'task.started') return { ...base, title: '任务开始 · 共 ' + event.plan.length + ' 步', detail: '' };
    if (event.type === 'task.completed') return { ...base, title: '任务完成', detail: event.summary };
    if (event.type === 'task.failed') return { ...base, title: '任务失败：' + event.message, detail: event.code };
    if (event.type === 'budget.warning') return { ...base, title: '令牌预算提示', detail: event.used + ' / ' + event.limit };
    return { ...base, title: event.type, detail: '' };
  });
});
</script>

<style scoped>
.feed { display: grid; gap: var(--space-2); }
.feed__head { display: flex; align-items: baseline; justify-content: space-between; }
.feed__title { font-size: var(--font-size-base); font-weight: var(--font-weight-semibold); }
.feed__hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.feed__empty { font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.feed__list { display: grid; gap: 2px; max-height: 320px; overflow: auto; }
.row { display: flex; align-items: flex-start; gap: var(--space-2); padding: var(--space-2); border-radius: var(--radius-xs); }
.row:hover { background: var(--color-surface-hover); }
.row__time { font-size: var(--font-size-xs); color: var(--color-text-tertiary); font-variant-numeric: tabular-nums; }
.row__icon { color: var(--color-primary); font-size: var(--font-size-sm); }
.row--tool-end .row__icon { color: var(--color-success); }
.row--task-failed .row__icon { color: var(--color-danger); }
.row__body { min-width: 0; }
.row__title { font-size: var(--font-size-sm); color: var(--color-text-primary); }
.row__detail { font-size: var(--font-size-xs); color: var(--color-text-tertiary); word-break: break-word; }
</style>
