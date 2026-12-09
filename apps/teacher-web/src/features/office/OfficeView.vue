<!-- 办公 Agent 工作台：选表 → 汇总 → 核对 → 需要时人工确认对外动作；一切结论都能回到源表核验 -->
<template>
  <AppPage :title="PAGE_TITLE" :description="PAGE_DESC">
    <template #actions>
      <AppTag :tone="statusTone">{{ statusLabel }}</AppTag>
      <AppButton v-if="active && task.state.taskId" size="sm" variant="outline" @click="task.cancel()">停止</AppButton>
    </template>

    <p v-if="task.state.error" class="banner">{{ task.state.error }}</p>

    <div class="layout">
      <div class="layout__main">
        <DataFilePanel :files="files" :selected="selected" @select="selected = $event" @upload="onUpload" />

        <AppCard title="任务指令">
          <div class="presets">
            <button v-for="preset in PRESETS" :key="preset.label" type="button" class="presets__btn" @click="prompt = preset.prompt">
              {{ preset.label }}
            </button>
          </div>
          <ComposerBox v-model="prompt" placeholder="例如：按班级汇总技能大赛报名表总分，并核对数据是否可用于报送" @submit="submit" />
          <p class="hint">{{ selected ? '已选源表：' + selected : '未选源表时，Agent 会在产物目录寻找最近一次汇总结果进行核对。' }}</p>
          <div class="run">
            <AppButton :disabled="!prompt.trim() || active" @click="submit(prompt)">开始执行</AppButton>
            <span class="hint">提交后可在右侧看到「数据核对」时间线：汇总、重算、确认、审计逐条留痕。</span>
          </div>
        </AppCard>

        <AgentApprovalCard v-if="task.state.approval" :approval="task.state.approval" @decide="task.decide" />
        <AgentPlanPanel v-if="task.state.plan.length" :steps="task.state.plan" />
        <AgentOutputStream v-if="task.state.output" :text="task.state.output" :live="active" title="执行说明" />
        <AgentActivityFeed v-if="task.state.events.length" :events="task.state.events" />
      </div>

      <aside class="layout__side">
        <AppCard title="任务结论">
          <p class="summary">{{ task.state.summary || '任务完成后在这里给出可核对结论。' }}</p>
        </AppCard>

        <AppCard title="数据核对">
          <AppTimeline :items="timeline" empty="开始任务后显示汇总、重算与确认节点。" />
        </AppCard>

        <AppCard v-if="sheetArtifact" title="汇总结果">
          <SheetPreview :artifact="sheetArtifact" />
        </AppCard>

        <AppCard title="产物">
          <div class="artifacts">
            <AgentArtifactCard v-for="item in task.state.artifacts" :key="item.id" :artifact="item" :url="artifactUrl(item.fileName ?? '')" />
          </div>
          <p v-if="!task.state.artifacts.length" class="hint">尚无产物。</p>
        </AppCard>
      </aside>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  AgentActivityFeed, AgentApprovalCard, AgentArtifactCard, AgentOutputStream, AgentPlanPanel,
  AppButton, AppCard, AppPage, AppTag, AppTimeline, ComposerBox,
} from '@superedu/ui';
import { artifactUrl, fetchInputFiles, uploadInputFile, type InputFile } from '../../app/api-client.ts';
import { useAgentTask } from '../../shared/useAgentTask.ts';
import DataFilePanel from './components/DataFilePanel.vue';
import SheetPreview from './components/SheetPreview.vue';

const PAGE_TITLE = '办公 Agent · 表格与公文工作台';
const PAGE_DESC = '面向高职院校日常办公：表格汇总与核对、通知公文起草；对外提交等高风险动作必须人工确认后才继续，并全程留痕。';

const PRESETS = [
  { label: '汇总并核对', prompt: '按班级汇总技能大赛报名表的总分，并核对这份表能不能直接用于报送' },
  { label: '两表比对', prompt: '把实训成绩汇总表和技能大赛报名表按班级做比对，列出只在其中一张表出现的记录' },
  { label: '起草通知', prompt: '起草一份关于技能大赛报名的通知，说明对象、时间、材料与联系人' },
  { label: '报送（需确认）', prompt: '把技能大赛报名汇总结果报送教务处，并生成一份报送说明' },
];

const task = useAgentTask();
const files = ref<InputFile[]>([]);
const selected = ref('');
const prompt = ref(PRESETS[0]?.prompt ?? '');

const active = computed(() => task.state.busy || task.state.status === 'running' || task.state.status === 'awaiting_approval');
const sheetArtifact = computed(() => task.state.artifacts.find((a) => a.type === 'sheet'));

const statusLabel = computed(() => {
  const map: Record<string, string> = {
    created: '待提交', running: '执行中', awaiting_approval: '等待确认', paused: '已暂停',
    completed: '已完成', failed: '失败', needs_revision: '待复核',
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

/** 时间线只挑「可追溯的关键节点」，而不是把事件流再抄一遍 */
type TimelineEntry = { title: string; meta?: string; tone?: 'info' | 'success' | 'warning' | 'danger' };
const timeline = computed<TimelineEntry[]>(() => {
  const items: TimelineEntry[] = [];
  for (const event of task.state.events) {
    if (event.type === 'tool.end' && ['sheet.read', 'sheet.transform', 'sheet.verify', 'outbound.prepare'].includes(event.tool)) {
      items.push({
        title: event.tool + (event.status === 'ok' ? ' 完成' : ' 未通过'),
        meta: event.resultDigest,
        tone: event.status === 'ok' ? 'success' : 'danger',
      });
    } else if (event.type === 'approval.required') {
      items.push({ title: '请求人工确认：' + event.action, meta: event.level + ' · 未确认前不执行', tone: 'warning' });
    } else if (event.type === 'task.resumed') {
      items.push({ title: '已确认，继续执行', meta: event.reason ?? '' });
    } else if (event.type === 'tool.end' && event.tool === 'outbound.submit') {
      items.push({ title: event.status === 'ok' ? '对外动作：仅登记审计' : '对外动作：未执行', meta: event.resultDigest, tone: event.status === 'ok' ? 'warning' : 'danger' });
    } else if (event.type === 'task.failed') {
      items.push({ title: '任务失败', meta: event.message, tone: 'danger' });
    }
  }
  return items;
});

async function refresh(): Promise<void> {
  try {
    const res = await fetchInputFiles();
    files.value = res.items;
    if (!selected.value && res.items[0]) selected.value = res.items[0].name;
  } catch {
    files.value = [];
  }
}

async function onUpload(payload: { name: string; text: string }): Promise<void> {
  try {
    await uploadInputFile(payload.name, payload.text);
    await refresh();
  } catch (err) {
    task.state.error = '保存数据文件失败：' + (err instanceof Error ? err.message : String(err));
  }
}

function submit(value: string): void {
  if (!value.trim()) return;
  void task.start({
    platform: 'office',
    prompt: value,
    attachments: selected.value ? [selected.value] : [],
    kbBaseIds: [],
    sandbox: 'workspace-write',
  });
}

onMounted(refresh);
onBeforeUnmount(() => task.dispose());
</script>

<style scoped>
.layout { display: grid; grid-template-columns: minmax(0, 2fr) minmax(300px, 1fr); gap: var(--space-6); align-items: start; }
@media (max-width: 1080px) { .layout { grid-template-columns: minmax(0, 1fr); } }
.layout__main { display: grid; gap: var(--space-4); min-width: 0; }
.layout__side { display: grid; gap: var(--space-4); position: sticky; top: var(--space-4); }
.banner { padding: var(--space-3); border-radius: var(--radius-sm); background: var(--color-code-bg);
  color: var(--color-danger); font-size: var(--font-size-sm); }
.presets { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-bottom: var(--space-2); }
.presets__btn { padding: 4px var(--space-3); border: 1px solid var(--color-border); border-radius: 999px;
  background: var(--color-surface); color: var(--color-text-secondary); font-size: var(--font-size-xs); cursor: pointer; }
.presets__btn:hover { border-color: var(--color-primary); color: var(--color-primary); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.run { display: flex; align-items: center; gap: var(--space-3); margin-top: var(--space-2); flex-wrap: wrap; }
.summary { font-size: var(--font-size-sm); color: var(--color-text-secondary); white-space: pre-wrap; }
.artifacts { display: grid; gap: var(--space-2); }
</style>
