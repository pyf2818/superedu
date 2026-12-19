<!--
  计划/步骤区：一行进度摘要（进度条 + 2/5 步 + 当前步），点开是有序步骤卡片。
  每步：状态图标（待办/进行中/完成/失败）+ 标题 + 可折叠的一行验收说明；进行中步骤高亮。
  只在任务运行中渲染（transcript 投影层已保证），默认展开看进度，跑完宿主随 busy 卸载。
-->
<template>
  <div class="plan" :class="{ 'plan--open': open }">
    <button type="button" class="plan__head" :aria-expanded="open" @click="open = !open">
      <span class="plan__icon"><AppIcon :name="headIcon" :size="14" /></span>
      <span class="plan__label">计划</span>
      <span class="plan__count">{{ props.done }}/{{ total }} 步</span>
      <span class="plan__bar"><i :style="{ width: pct + '%' }" /></span>
      <span v-if="props.active" class="plan__active">{{ props.active }}</span>
      <AppIcon class="plan__chev" :name="open ? 'chevronDown' : 'chevronRight'" :size="12" />
    </button>
    <ol v-if="open" class="plan__steps">
      <li v-for="step in props.steps" :key="step.id" class="step" :class="'step--' + step.status">
        <span class="step__mark" :title="statusLabel(step.status)">
          <AppIcon v-if="step.status === 'done'" name="check" :size="12" />
          <AppIcon v-else-if="step.status === 'blocked'" name="close" :size="12" />
          <i v-else-if="step.status === 'doing'" class="step__spin" />
          <i v-else class="step__dot" />
        </span>
        <div class="step__body">
          <button type="button" class="step__title" :aria-expanded="openSteps.has(step.id)" @click="toggleStep(step)">
            {{ step.title }}
          </button>
          <p v-if="openSteps.has(step.id) && step.acceptance" class="step__accept">{{ step.acceptance }}</p>
        </div>
      </li>
    </ol>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import type { PlanStep } from '@superedu/sdk';
import AppIcon from '../primitives/AppIcon.vue';

const props = defineProps<{ steps: PlanStep[]; done: number; active?: string }>();
/** 任务运行中挂载时就展开：用户要随时看见进行到哪一步；手动可收 */
const open = ref(true);
const openSteps = reactive(new Set<string>());

const total = computed(() => props.steps.length);
const pct = computed(() => Math.round((props.done / Math.max(1, total.value)) * 100));
const headIcon = computed(() => (
  props.steps.some((s) => s.status === 'blocked') ? 'close'
    : props.done >= total.value ? 'check'
    : 'tasks'
));
const statusLabel = (s: PlanStep['status']): string => (
  s === 'done' ? '已完成' : s === 'doing' ? '进行中' : s === 'blocked' ? '受阻' : '待办'
);

function toggleStep(step: PlanStep): void {
  if (openSteps.has(step.id)) openSteps.delete(step.id);
  else openSteps.add(step.id);
}
</script>

<style scoped>
/* 区块外壳：轻边框卡片，进度条与步骤共用一套圆角/间距 token */
.plan { border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-bg-elevated); overflow: hidden; }
.plan__head {
  display: flex; align-items: center; gap: var(--space-2); width: 100%; padding: var(--space-2) var(--space-3);
  border: 0; background: transparent; color: var(--color-text-tertiary); font-size: var(--font-size-xs);
  cursor: pointer; text-align: left;
}
.plan__head:hover { background: var(--color-surface-hover); color: var(--color-text-secondary); }
.plan__icon { display: grid; place-items: center; width: 22px; height: 22px; flex: none; border-radius: var(--radius-xs); background: var(--color-code-bg); color: var(--color-accent); }
.plan__label { flex: none; font-weight: var(--font-weight-semibold); color: var(--color-text-primary); }
.plan__count { flex: none; font-variant-numeric: tabular-nums; }
.plan__bar { flex: 1 1 48px; max-width: 140px; height: 3px; border-radius: 2px; background: var(--color-border); overflow: hidden; }
.plan__bar i { display: block; height: 100%; background: var(--color-accent); transition: width var(--duration-base) ease; }
.plan__active { flex: 0 1 auto; min-width: 0; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text-secondary); }
.plan__chev { flex: none; margin-left: auto; color: var(--color-text-tertiary); transition: transform var(--duration-fast) ease; }

/* 步骤卡片：左图标 + 右标题/验收说明，进行中整行高亮 */
.plan__steps { margin: 0; padding: 0 var(--space-1); list-style: none; border-top: 1px solid var(--color-border); }
.step { display: flex; gap: var(--space-2); align-items: flex-start; padding: var(--space-2); transition: background var(--duration-fast) ease; }
.step + .step { border-top: 1px solid var(--color-border); }
.step__mark { display: grid; place-items: center; width: 18px; flex: none; margin-top: 1px; color: var(--color-text-tertiary); }
.step__dot { width: 6px; height: 6px; border-radius: 50%; border: 1.5px solid var(--color-border-strong); }
.step__spin { width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--color-accent-soft); border-top-color: var(--color-accent); animation: step-spin 900ms linear infinite; }
@keyframes step-spin { to { transform: rotate(360deg); } }
.step--done .step__mark { color: var(--color-success); }
.step--blocked .step__mark { color: var(--color-danger); }
.step--doing { background: var(--color-accent-soft); }
.step--doing .step__title { color: var(--color-text-primary); }
.step__body { min-width: 0; flex: 1 1 auto; }
.step__title {
  display: block; width: 100%; padding: 0; border: 0; background: transparent; cursor: pointer; text-align: left;
  font-size: var(--font-size-sm); color: var(--color-text-secondary);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.step__title:hover { color: var(--color-primary); }
.step__accept { margin: 2px 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
