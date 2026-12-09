/**
 * 脚手架生成器 20 · 办公 Agent 工作台（M3 UI）
 * 分层：primitives（表格/时间线）→ features/office 组件 → 视图；视图只消费状态机，不自己拼事件。
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = process.cwd();
const files = [];
const w = (rel, content) => {
  files.push(rel);
  const p = join(ROOT, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content.replace(/\r?\n/g, '\n'), 'utf8');
};
const P = 'packages/ui/src/primitives/';
const F = 'apps/teacher-web/src/features/office/';

/* 迁移清理：状态机已下沉到 shared/，旧的 feature 内副本必须移除，否则会出现两份真相 */
const stale = join(ROOT, 'apps/teacher-web/src/features/teaching/composables/useAgentTask.ts');
if (existsSync(stale)) {
  rmSync(stale);
  console.log('已移除迁移前的旧文件：features/teaching/composables/useAgentTask.ts');
}
const staleDir = join(ROOT, 'apps/teacher-web/src/features/teaching/composables');
try { rmSync(staleDir, { recursive: false }); } catch { /* 目录非空或不存在都无需处理 */ }

/* --------------------------------------------------------- AppDataTable.vue */
w(P + 'AppDataTable.vue', `<!-- 数据表格：办公 Agent 的汇总/比对结果展示；数字右对齐，超宽横向滚动不撑破布局 -->
<template>
  <div class="dt">
    <table class="dt__table">
      <thead>
        <tr>
          <th v-for="(col, i) in columns" :key="'h' + i" :class="{ 'dt__num': align(i) }">{{ col }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, r) in rows" :key="'r' + r">
          <td v-for="(cell, i) in row" :key="'c' + i" :class="{ 'dt__num': align(i) }">{{ cell }}</td>
        </tr>
      </tbody>
    </table>
    <p v-if="!rows.length" class="dt__empty">{{ empty }}</p>
  </div>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{ columns: string[]; rows: string[][]; empty?: string; numeric?: number[] }>(), {
  empty: '暂无数据',
});

/** 数值列判定：优先用外部指定的列号，否则按首行数据自动判断，展示层不猜业务含义只做对齐 */
function align(index: number): boolean {
  if (props.numeric?.length) return props.numeric.includes(index);
  const sample = props.rows.find((row) => (row[index] ?? '') !== '')?.[index] ?? '';
  return /^-?\\d+(\\.\\d+)?$/.test(sample.trim());
}
</script>

<style scoped>
.dt { overflow: auto; max-height: 320px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.dt__table { width: 100%; border-collapse: collapse; font-size: var(--font-size-sm); }
.dt__table th, .dt__table td { padding: 6px var(--space-3); text-align: left; white-space: nowrap;
  border-bottom: 1px solid var(--color-border); }
.dt__table th { position: sticky; top: 0; background: var(--color-surface-raised); font-weight: var(--font-weight-semibold);
  color: var(--color-text-secondary); }
.dt__table tr:last-child td { border-bottom: none; }
.dt__num { text-align: right; font-variant-numeric: tabular-nums; }
.dt__empty { padding: var(--space-3); color: var(--color-text-tertiary); font-size: var(--font-size-sm); }
</style>
`);

/* ---------------------------------------------------------- AppTimeline.vue */
w(P + 'AppTimeline.vue', `<!-- 时间线：任务关键节点（提交/汇总/核对/确认/审计）按发生顺序展示，替代日志堆砌 -->
<template>
  <ol class="tl">
    <li v-for="(item, i) in items" :key="i" class="tl__item" :class="'tl__item--' + (item.tone ?? 'info')">
      <span class="tl__dot" aria-hidden="true"></span>
      <div class="tl__body">
        <p class="tl__title">{{ item.title }}</p>
        <p v-if="item.meta" class="tl__meta">{{ item.meta }}</p>
      </div>
    </li>
  </ol>
  <p v-if="!items.length" class="tl__empty">{{ empty }}</p>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  items: Array<{ title: string; meta?: string; tone?: 'info' | 'success' | 'warning' | 'danger' }>;
  empty?: string;
}>(), { empty: '暂无节点' });
</script>

<style scoped>
.tl { display: grid; gap: var(--space-3); margin: 0; padding: 0; list-style: none; }
.tl__item { position: relative; display: grid; grid-template-columns: 12px minmax(0, 1fr); gap: var(--space-2); }
.tl__item::before { content: ''; position: absolute; left: 5px; top: 14px; bottom: -14px; width: 1px; background: var(--color-border); }
.tl__item:last-child::before { display: none; }
.tl__dot { width: 10px; height: 10px; margin-top: 3px; border-radius: 50%; background: var(--color-primary); }
.tl__item--success .tl__dot { background: var(--color-success); }
.tl__item--warning .tl__dot { background: var(--color-warning); }
.tl__item--danger .tl__dot { background: var(--color-danger); }
.tl__title { font-size: var(--font-size-sm); color: var(--color-text); }
.tl__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); word-break: break-word; }
.tl__empty { color: var(--color-text-tertiary); font-size: var(--font-size-sm); }
</style>
`);

/* ------------------------------------------------------- DataFilePanel.vue */
w(F + 'components/DataFilePanel.vue', `<!-- 数据文件面板：办公 Agent 的源表入口（选择已有表 / 粘贴 CSV 上传），列名与行数来自服务端画像 -->
<template>
  <AppCard title="数据文件">
    <p class="hint">源表只做读取，汇总结果另存为产物；选中文件会随任务一起提交，Agent 不需要猜路径。</p>
    <ul class="files">
      <li v-for="file in files" :key="file.name" class="files__item" :class="{ 'files__item--on': file.name === selected }">
        <button type="button" class="files__btn" @click="emit('select', file.name === selected ? '' : file.name)">
          <span class="files__name">{{ file.name }}</span>
          <span class="files__meta">{{ file.rows }} 行 · {{ file.header.length }} 列 · {{ sizeLabel(file.size) }}</span>
        </button>
        <AppTag v-if="file.name === selected" tone="primary">已选</AppTag>
      </li>
    </ul>
    <p v-if="!files.length" class="hint">还没有数据文件，可在下方粘贴 CSV 后保存。</p>

    <details class="paste">
      <summary>粘贴 CSV 保存为新文件</summary>
      <input v-model="name" class="paste__name" placeholder="文件名，例如 技能大赛报名表.csv" />
      <textarea v-model="text" class="paste__text" rows="5" placeholder="姓名,班级,总分&#10;张三,计应2301,88"></textarea>
      <div class="paste__acts">
        <AppButton size="sm" :disabled="!name.trim() || !text.trim()" @click="save">保存并刷新</AppButton>
        <span v-if="message" class="paste__msg">{{ message }}</span>
      </div>
    </details>
  </AppCard>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { AppButton, AppCard, AppTag } from '@superedu/ui';
import type { InputFile } from '../../../app/api-client.ts';

defineProps<{ files: InputFile[]; selected: string }>();
const emit = defineEmits<{ select: [name: string]; upload: [payload: { name: string; text: string }] }>();

const name = ref('');
const text = ref('');
const message = ref('');

function sizeLabel(size: number): string {
  return size < 1024 ? size + ' B' : Math.round(size / 1024) + ' KB';
}

function save(): void {
  emit('upload', { name: name.value.trim(), text: text.value });
  message.value = '已提交保存：' + name.value.trim();
  text.value = '';
  name.value = '';
}
</script>

<style scoped>
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.files { display: grid; gap: var(--space-2); margin: var(--space-2) 0; padding: 0; list-style: none; }
.files__item { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.files__item--on { border-color: var(--color-primary); background: var(--color-primary-soft); }
.files__btn { flex: 1; display: grid; gap: 2px; text-align: left; background: none; border: none; cursor: pointer;
  color: var(--color-text); }
.files__name { font-size: var(--font-size-sm); }
.files__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.paste { margin-top: var(--space-2); font-size: var(--font-size-sm); }
.paste__name, .paste__text { width: 100%; margin-top: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface);
  color: var(--color-text); font-family: var(--font-family-mono); font-size: var(--font-size-xs); }
.paste__acts { display: flex; align-items: center; gap: var(--space-3); margin-top: var(--space-2); }
.paste__msg { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
`);

/* -------------------------------------------------------- SheetPreview.vue */
w(F + 'components/SheetPreview.vue', `<!-- 表格产物预览：直接读产物文件解析成表格，避免「只给下载链接、内容不可见」 -->
<template>
  <div class="sp">
    <div class="sp__head">
      <span class="sp__name">{{ artifact.fileName }}</span>
      <a class="sp__link" :href="url" target="_blank" rel="noreferrer">原文件</a>
    </div>
    <p v-if="error" class="sp__error">{{ error }}</p>
    <AppDataTable v-else :columns="table.header" :rows="table.rows" empty="正在读取…" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { AppDataTable } from '@superedu/ui';
import type { ArtifactRef } from '@superedu/sdk';
import { artifactUrl } from '../../../app/api-client.ts';

const props = defineProps<{ artifact: ArtifactRef }>();
const table = ref<{ header: string[]; rows: string[][] }>({ header: [], rows: [] });
const error = ref('');
const url = computed(() => artifactUrl(props.artifact.fileName ?? ''));

/** 与服务端同一套朴素解析：支持逗号/制表符，去引号；预览只看前 100 行 */
function parse(text: string): { header: string[]; rows: string[][] } {
  const lines = text.split(/\\r?\\n/).filter((l) => l.trim().length > 0);
  const first = lines[0] ?? '';
  const delimiter = first.includes('\\t') ? '\\t' : ',';
  const cells = (line: string) => line.split(delimiter).map((c) => c.trim().replace(/^"(.*)"$/, '$1'));
  return { header: first ? cells(first) : [], rows: lines.slice(1, 101).map(cells) };
}

async function load(): Promise<void> {
  error.value = '';
  try {
    const res = await fetch(url.value);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    table.value = parse(await res.text());
  } catch (err) {
    error.value = '预览失败：' + (err instanceof Error ? err.message : String(err));
  }
}

onMounted(load);
watch(() => props.artifact.fileName, load);
</script>

<style scoped>
.sp { display: grid; gap: var(--space-2); }
.sp__head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
.sp__name { font-family: var(--font-family-mono); font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.sp__link { font-size: var(--font-size-xs); color: var(--color-primary); }
.sp__error { font-size: var(--font-size-xs); color: var(--color-danger); }
</style>
`);

/* ------------------------------------------------------------ OfficeView.vue */
w(F + 'OfficeView.vue', `<!-- 办公 Agent 工作台：选表 → 汇总 → 核对 → 需要时人工确认对外动作；一切结论都能回到源表核验 -->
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
    role: 'teacher',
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
`);console.log('generator 20 (office ui) done, files: ' + files.length);