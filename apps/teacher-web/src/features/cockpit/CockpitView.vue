<!-- 电脑控制驾驶舱：演示 → 逐条核对 → 人工决定 → 留痕；通道未接入时如实说明 -->
<template>
  <AppPage :title="PAGE_TITLE" :description="PAGE_DESC">
    <template #actions>
      <AppTag :tone="channel === 'connected' ? 'success' : 'warning'">
        桌面通道{{ channel === 'connected' ? '已接入' : '未接入' }}
      </AppTag>
      <AppButton v-if="busy" size="sm" variant="outline" @click="task.cancel()">停止</AppButton>
    </template>

    <p v-if="error" class="banner">{{ error }}</p>

    <div class="layout">
      <div class="layout__main">
        <AppCard title="操作目标" description="只生成演示清单；是否真的操作电脑由你决定">
          <ComposerBox v-model="goal" placeholder="例如：把技能大赛报名表汇总后提交到教务处平台" @submit="generate" />
          <div class="run">
            <AppButton :disabled="!goal.trim() || busy" @click="generate(goal)">生成演示清单</AppButton>
            <span class="hint">生成过程进入任务事件流，可在「任务与空间」回放。</span>
          </div>
        </AppCard>

        <PlanStepList :plan="plan" />
        <AgentActivityFeed v-if="task.state.events.length" :events="task.state.events" />
      </div>

      <aside class="layout__side">
        <DecisionCard :plan="plan" :plan-file="planFile" :busy="busy" :result="decisionResult" @decide="decide" />
        <GuardPanel :config="config" />
        <ChannelPanel />
        <AppCard title="历史清单">
          <AppTimeline :items="historyItems" empty="还没有生成过演示清单。" />
        </AppCard>
      </aside>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { AgentActivityFeed, AppButton, AppCard, AppPage, AppTag, AppTimeline, ComposerBox } from '@superedu/ui';
import {
  decideCockpit, fetchCockpitConfig, fetchCockpitPlan, fetchCockpitPlans,
  type CockpitConfig, type CockpitPlan, type CockpitPlanSummary,
} from '../../app/api-client.ts';
import { useAgentTask } from '../../shared/useAgentTask.ts';
import DecisionCard from './components/DecisionCard.vue';
import GuardPanel from './components/GuardPanel.vue';
import PlanStepList from './components/PlanStepList.vue';
import ChannelPanel from './components/ChannelPanel.vue';

const PAGE_TITLE = '电脑控制驾驶舱';
const PAGE_DESC = '把「让 Agent 操作电脑」变成可控流程：先出演示清单、再逐条核对、人工决定后再谈执行，全程留痕。桌面通道仍未接入；浏览器填报通道已可用（右侧面板），提交属 L3 需先确认计划指纹。';

const EMPTY_CONFIG: CockpitConfig = {
  apps: [], sites: [], blocked: [], channel: 'not_connected', levels: [],
  note: '配置加载中…',
};

const task = useAgentTask();
const goal = ref('按班级汇总技能大赛报名表，并提交到教务处平台');
const config = ref<CockpitConfig>(EMPTY_CONFIG);
const plan = ref<CockpitPlan | null>(null);
const planFile = ref('');
const decisionResult = ref('');
const history = ref<CockpitPlanSummary[]>([]);
const error = ref('');

const channel = computed(() => config.value.channel);
const busy = computed(() => task.state.busy || task.state.status === 'running' || task.state.status === 'awaiting_approval');
const historyItems = computed(() => history.value.map((item) => ({
  title: item.goal,
  meta: item.steps + ' 步 · 需确认 ' + item.approvals + ' 步',
})));

async function loadConfig(): Promise<void> {
  try {
    config.value = await fetchCockpitConfig();
  } catch (err) {
    error.value = '读取能力边界失败：' + (err instanceof Error ? err.message : String(err));
  }
}

async function refreshPlans(): Promise<void> {
  try {
    const res = await fetchCockpitPlans();
    history.value = res.items;
    const latest = res.items[0];
    if (latest) { planFile.value = latest.file; plan.value = await fetchCockpitPlan(latest.file); }
  } catch (err) {
    error.value = '读取演示清单失败：' + (err instanceof Error ? err.message : String(err));
  }
}

function generate(value: string): void {
  if (!value.trim()) return;
  decisionResult.value = '';
  void task.start({
    platform: 'office',
    prompt: '请用 computer.plan 生成演示清单，目标：' + value,
    kbBaseIds: [],
    sandbox: 'workspace-write',
  });
}

async function decide(decision: 'approve' | 'reject'): Promise<void> {
  if (!planFile.value) return;
  try {
    const res = await decideCockpit(planFile.value, decision);
    decisionResult.value = res.message + (res.executed ? '' : '（executed=false）');
    await refreshPlans();
  } catch (err) {
    error.value = '登记执行决定失败：' + (err instanceof Error ? err.message : String(err));
  }
}

/** 内核生成完清单后刷新一次：以事件流为准，不用定时器猜 */
watch(() => task.state.events.length, () => {
  const done = task.state.events.some((e) => e.type === 'tool.end' && e.tool === 'computer.plan');
  if (done) void refreshPlans();
});

onMounted(() => {
  void loadConfig();
  void refreshPlans();
});
onBeforeUnmount(() => task.dispose());
</script>

<style scoped>
.layout { display: grid; grid-template-columns: minmax(0, 2fr) minmax(300px, 1fr); gap: var(--space-6); align-items: start; }
@media (max-width: 1080px) { .layout { grid-template-columns: minmax(0, 1fr); } }
.layout__main { display: grid; gap: var(--space-4); min-width: 0; }
.layout__side { display: grid; gap: var(--space-4); position: sticky; top: var(--space-4); }
.banner { padding: var(--space-3); border-radius: var(--radius-sm); background: var(--color-code-bg);
  color: var(--color-danger); font-size: var(--font-size-sm); }
.run { display: flex; align-items: center; gap: var(--space-3); margin-top: var(--space-2); flex-wrap: wrap; }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
