<!--
  工具调用轨迹：默认收成一行摘要（「已调用 6 次工具 · 检索 3 · 写文件 2」），
  点开才看逐条明细（按轮分组），每条含状态图标、参数、耗时；失败条目红字置顶提示原因。
  执行中（有 running 条目）默认展开，跑完自动收成一行可点回。
-->
<template>
  <div class="trace" :class="{ 'trace--open': open }">
    <button type="button" class="trace__head" :aria-expanded="open" @click="open = !open">
      <span class="trace__icon"><AppIcon :name="running ? 'tasks' : failed ? 'close' : 'check'" :size="13" /></span>
      <span class="trace__title">{{ running ? '正在调用工具' : '工具调用轨迹' }}</span>
      <span class="trace__summary">{{ summary }}</span>
      <span v-if="failed" class="trace__fail">{{ failed }} 次失败</span>
      <AppIcon class="trace__chev" :name="open ? 'chevronDown' : 'chevronRight'" :size="12" />
    </button>
    <div v-if="open" class="trace__body">
      <p v-if="firstError" class="trace__first-err">{{ firstError }}</p>
      <div v-for="grp in rounds" :key="grp.round" class="trace__round">
        <span class="trace__round-tag">第 {{ grp.round }} 轮</span>
        <span v-if="grp.parallel > 1" class="trace__round-sub">{{ grp.parallel }} 路并行</span>
        <div class="trace__list">
          <div v-for="tool in grp.tools" :key="tool.key" class="tline" :class="'tline--' + tool.status">
            <span class="tline__mark"><AppIcon v-if="tool.status === 'ok'" name="check" :size="12" /><AppIcon v-else-if="tool.status === 'error'" name="close" :size="12" /><i v-else class="tline__spin" /></span>
            <AppIcon class="tline__icon" :name="toolIcon(tool.name)" :size="12" />
            <span class="tline__name">{{ toolLabel(tool.name) }}</span>
            <span v-if="tool.arg" class="tline__arg">{{ tool.arg }}</span>
            <span v-if="isRisky(tool.risk)" class="tline__risk">{{ tool.risk }}</span>
            <span v-if="tool.latencyMs !== undefined && tool.status !== 'running'" class="tline__ms">{{ tool.latencyMs }}ms</span>
            <span v-if="tool.status === 'running'" class="tline__state">执行中…</span>
            <button v-if="tool.digest" type="button" class="tline__more" @click="toggle(tool.key)">{{ openTools.has(tool.key) ? '收起' : '摘要' }}</button>
            <p v-show="openTools.has(tool.key) && tool.digest" class="tline__out">{{ tool.digest }}</p>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import AppIcon from '../primitives/AppIcon.vue';
import { toolIcon, toolLabel } from './tool-labels.ts';
import { groupByRound } from './thread-rows.ts';
import type { ToolRow } from './transcript.ts';

const props = defineProps<{ tools: ToolRow[]; running: boolean }>();
/** 有在跑的条目就展开；跑完自动收成一行，用户可手动点回 */
const open = ref(props.running);
watch(() => props.running, (running) => { if (!running) open.value = false; });
const openTools = reactive(new Set<string>());

const failed = computed(() => props.tools.filter((t) => t.status === 'error').length);
const rounds = computed(() => groupByRound(props.tools));
const firstError = computed(() => {
  const hit = props.tools.find((t) => t.status === 'error');
  return hit ? toolLabel(hit.name) + '：' + (hit.digest || '执行失败') : '';
});
const summary = computed(() => {
  const parts: string[] = [];
  for (const grp of groupByLabel(props.tools)) parts.push(grp.count > 1 ? grp.label + ' ' + grp.count : grp.label);
  return props.tools.length + ' 次调用' + (parts.length ? ' · ' + parts.join(' · ') : '');
});

function groupByLabel(list: ToolRow[]): Array<{ label: string; count: number }> {
  const map = new Map<string, number>();
  for (const t of list) map.set(toolLabel(t.name), (map.get(toolLabel(t.name)) ?? 0) + 1);
  return [...map.entries()].map(([label, count]) => ({ label, count }));
}
function isRisky(risk: string): boolean { return risk === 'L3' || risk === 'L4'; }
function toggle(key: string): void {
  if (openTools.has(key)) openTools.delete(key);
  else openTools.add(key);
}
</script>

<style scoped>
.trace { border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-bg-elevated); overflow: hidden; }
.trace__head {
  display: flex; align-items: center; gap: var(--space-2); width: 100%; padding: var(--space-2) var(--space-3);
  border: 0; background: transparent; color: var(--color-text-tertiary); font-size: var(--font-size-xs);
  cursor: pointer; text-align: left;
}
.trace__head:hover { background: var(--color-surface-hover); color: var(--color-text-secondary); }
.trace__icon { display: grid; place-items: center; width: 22px; height: 22px; flex: none; border-radius: var(--radius-xs); background: var(--color-code-bg); }
.trace__icon :deep(svg) { color: var(--color-text-tertiary); }
.trace--open .trace__icon :deep(svg), .trace__icon :deep(.tline__spin) { color: var(--color-accent); }
.trace__title { flex: none; font-weight: var(--font-weight-semibold); color: var(--color-text-primary); }
.trace__summary { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.trace__fail { flex: none; padding: 0 6px; border-radius: var(--radius-xs); background: var(--color-danger); color: var(--color-text-inverse); font-size: 10px; font-weight: var(--font-weight-semibold); }
.trace__chev { flex: none; color: var(--color-text-tertiary); transition: transform var(--duration-fast) ease; }
.trace__body { border-top: 1px solid var(--color-border); padding: var(--space-2) var(--space-3) var(--space-3); display: grid; gap: var(--space-2); }
.trace__first-err { margin: 0; padding: 6px 10px; border-radius: var(--radius-sm); background: var(--color-code-bg); border-left: 2px solid var(--color-danger); color: var(--color-danger); font-size: var(--font-size-xs); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.trace__round { display: grid; grid-template-columns: 52px minmax(0, 1fr); column-gap: var(--space-2); align-items: start; }
.trace__round-tag { justify-self: start; margin: 3px 0 0 2px; padding: 1px 8px; border-radius: var(--radius-full); background: var(--color-surface-hover); color: var(--color-text-secondary); font-size: 10px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.trace__round-sub { grid-column: 2; font-size: 10px; color: var(--color-text-tertiary); margin-top: 2px; }
.trace__list { grid-column: 2; display: grid; gap: 1px; min-width: 0; }

/* 单条工具行：失败红、进行中转圈；摘要行点开看结果 */
.tline { display: flex; align-items: center; gap: 6px; min-width: 0; padding: 4px 4px; border-radius: var(--radius-sm); font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.tline:hover { background: var(--color-surface-hover); }
.tline__mark { display: grid; place-items: center; width: 14px; flex: none; color: var(--color-success); }
.tline--error .tline__mark { color: var(--color-danger); }
.tline__spin { width: 9px; height: 9px; border-radius: 50%; border: 1.5px solid var(--color-border-strong); border-top-color: var(--color-accent); animation: trace-spin 900ms linear infinite; }
@keyframes trace-spin { to { transform: rotate(360deg); } }
.tline__icon { flex: none; color: var(--color-text-tertiary); display: grid; place-items: center; }
.tline__name { flex: none; font-weight: var(--font-weight-medium); color: var(--color-text-primary); }
.tline--error .tline__name { color: var(--color-danger); }
.tline--running .tline__name { color: var(--color-accent); }
.tline__arg { flex: 0 1 auto; min-width: 0; color: var(--color-text-tertiary); font-family: var(--font-family-mono); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tline__risk { flex: none; padding: 0 5px; border-radius: var(--radius-xs); background: var(--color-code-bg); color: var(--color-warning); font-size: 10px; }
.tline__ms { flex: none; margin-left: auto; color: var(--color-text-tertiary); font-size: 10px; font-variant-numeric: tabular-nums; }
.tline__state { flex: none; margin-left: auto; color: var(--color-text-tertiary); font-size: 10px; }
.tline__more { flex: none; margin-left: auto; padding: 1px 8px; border: 1px solid var(--color-border); border-radius: var(--radius-full); background: transparent; color: var(--color-text-tertiary); font-size: 10px; cursor: pointer; }
.tline__more:hover { border-color: var(--color-accent); color: var(--color-accent); }
.tline__out { margin: 2px 0 4px 34px; padding: 5px 10px; border-left: 2px solid var(--color-border); border-radius: 0 var(--radius-xs) var(--radius-xs) 0; background: var(--color-code-bg); font-size: 11px; color: var(--color-text-tertiary); line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
.tline--error .tline__out { border-left-color: var(--color-danger); color: var(--color-danger); }
@media (max-width: 680px) {
  .trace__round { grid-template-columns: 1fr; }
  .trace__round-sub, .trace__list { grid-column: 1; }
}
</style>
