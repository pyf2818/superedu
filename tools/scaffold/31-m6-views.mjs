/**
 * 脚手架生成器 31 · M6 资源面视图（知识库 / 产物中心 / 任务与空间 / 我的课堂）
 * 视图只做编排：取数、选库、把事件转成 SDK 调用；渲染拆到同目录 components 下的小组件。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = process.cwd();
const files = [];
const w = (rel, content) => {
  files.push(rel);
  const abs = join(ROOT, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, 'utf8');
};

/* ───────────────── 教师端 · 我的知识库 ───────────────── */

w('apps/teacher-web/src/features/knowledge/components/BaseList.vue', `<!-- 知识库列表：可见性一眼可见，公开/收回是可以立即执行的动作 -->
<template>
  <AppCard title="我的知识库">
    <ul class="list">
      <li v-for="base in bases" :key="base.id" class="item" :class="{ 'item--on': base.id === activeId }">
        <button class="item__main" type="button" @click="emit('pick', base.id)">
          <span class="item__name">{{ base.name }}</span>
          <span class="item__meta">
            {{ base.course || '未标注课程' }} · {{ base.visibility === 'public' ? '全校可见' : '仅本人可见' }}
          </span>
        </button>
        <AppButton size="sm" variant="outline" :disabled="busy" @click="emit('toggle', base)">
          {{ base.visibility === 'public' ? '收回' : '公开' }}
        </AppButton>
      </li>
    </ul>
    <p v-if="!bases.length" class="hint">还没有知识库：用下面的表单新建一个，再把讲义或课程标准粘贴进去。</p>

    <details class="add" open>
      <summary>新建知识库</summary>
      <input v-model="name" class="field" placeholder="名称，例如 Python 程序设计基础 · 实训资料" />
      <input v-model="course" class="field" placeholder="课程/归属（可留空）" />
      <select v-model="visibility" class="field">
        <option value="private">仅本人可见</option>
        <option value="public">全校可见</option>
      </select>
      <div class="acts">
        <AppButton size="sm" :disabled="busy || name.trim().length < 2" @click="create">创建</AppButton>
        <span class="hint">新建默认不公开，确认内容无误后再公开给学生。</span>
      </div>
    </details>
  </AppCard>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { AppButton, AppCard } from '@superedu/ui';
import type { KbBase } from '@superedu/sdk';

defineProps<{ bases: KbBase[]; activeId: string; busy: boolean }>();
const emit = defineEmits<{
  pick: [baseId: string];
  toggle: [base: KbBase];
  create: [input: { name: string; course?: string; visibility: 'public' | 'private' }];
}>();

const name = ref('');
const course = ref('');
const visibility = ref<'public' | 'private'>('private');

function create(): void {
  emit('create', { name: name.value.trim(), course: course.value.trim() || undefined, visibility: visibility.value });
  name.value = '';
  course.value = '';
  visibility.value = 'private';
}
</script>

<style scoped>
.list { display: grid; gap: var(--space-2); margin: 0 0 var(--space-3); padding: 0; list-style: none; }
.item { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.item--on { border-color: var(--color-primary); }
.item__main { flex: 1; display: grid; gap: 2px; text-align: left; background: none; border: 0; cursor: pointer; color: inherit; }
.item__name { font-size: var(--font-size-sm); }
.item__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.add { font-size: var(--font-size-sm); }
.field { width: 100%; margin-bottom: var(--space-2); padding: var(--space-2); font-size: var(--font-size-sm);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text); }
.acts { display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
`);

w('apps/teacher-web/src/features/knowledge/components/DocWorkspace.vue', `<!-- 库内文档：粘贴即入库（切块后进检索），删除只影响本库 -->
<template>
  <AppCard :title="activeBase ? activeBase.name : '库内文档'">
    <p class="hint">
      {{ activeBase ? (activeBase.visibility === 'public' ? '当前公开：学生端检索可见' : '当前未公开：仅你自己可见') : '先在左侧选择或新建知识库' }}
    </p>

    <ul class="docs">
      <li v-for="doc in docs" :key="doc.id" class="doc">
        <button class="doc__main" type="button" @click="emit('preview', doc)">
          <span class="doc__title">{{ doc.title }}</span>
          <span class="doc__meta">{{ doc.size }} 字 · {{ doc.mime }}</span>
        </button>
        <AppButton size="sm" variant="ghost" :disabled="busy" @click="emit('remove', doc)">删除</AppButton>
      </li>
    </ul>
    <p v-if="activeBase && !docs.length" class="hint">这个库里还没有文档。</p>

    <pre v-if="preview" class="preview">{{ preview.preview }}…</pre>

    <details class="add">
      <summary>上传文档（粘贴 Markdown / 纯文本）</summary>
      <input v-model="title" class="field" placeholder="文档标题，例如 第 3 章 函数与模块 讲义" />
      <textarea v-model="text" class="field field--area" rows="8" placeholder="粘贴正文。入库后会按标题切块并进入检索索引。"></textarea>
      <div class="acts">
        <AppButton size="sm" :disabled="busy || !activeBase || title.trim().length < 2 || text.trim().length < 20" @click="upload">上传</AppButton>
        <span class="hint">正文少于 20 字不入库，避免产生无检索价值的碎片。</span>
      </div>
    </details>
  </AppCard>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { AppButton, AppCard } from '@superedu/ui';
import type { KbDocSummary, KbBase } from '@superedu/sdk';

defineProps<{ activeBase: KbBase | null; docs: KbDocSummary[]; preview: KbDocSummary | null; busy: boolean }>();
const emit = defineEmits<{
  preview: [doc: KbDocSummary];
  remove: [doc: KbDocSummary];
  upload: [input: { title: string; text: string }];
}>();

const title = ref('');
const text = ref('');

function upload(): void {
  emit('upload', { title: title.value.trim(), text: text.value });
  title.value = '';
  text.value = '';
}
</script>

<style scoped>
.docs { display: grid; gap: var(--space-2); margin: 0 0 var(--space-2); padding: 0; list-style: none; }
.doc { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.doc__main { flex: 1; display: grid; gap: 2px; text-align: left; background: none; border: 0; cursor: pointer; color: inherit; }
.doc__title { font-size: var(--font-size-sm); }
.doc__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.preview { max-height: 180px; overflow: auto; padding: var(--space-2); font-size: var(--font-size-xs);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface-sunken, var(--color-surface)); }
.add { font-size: var(--font-size-sm); }
.field { width: 100%; margin-bottom: var(--space-2); padding: var(--space-2); font-size: var(--font-size-sm);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text); }
.field--area { font-family: var(--font-family-mono); resize: vertical; }
.acts { display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
`);

w('apps/teacher-web/src/features/knowledge/KnowledgeView.vue', `<!-- 我的知识库：库 → 文档 → 可见性；学生端能不能检索到，取决于这里的公开开关 -->
<template>
  <AppPage title="我的知识库" subtitle="课程资料、讲义与标准文件；公开后学生端可检索">
    <p v-if="message" class="hint">{{ message }}</p>
    <div class="grid">
      <BaseList :bases="bases" :active-id="activeBaseId" :busy="busy" @pick="pick" @toggle="toggle" @create="createBase" />
      <DocWorkspace :active-base="activeBase" :docs="docs" :preview="preview" :busy="busy"
        @preview="preview = $event" @remove="removeDoc" @upload="upload" />
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { AppPage } from '@superedu/ui';
import {
  createKbBase, fetchKbBases, fetchKbDocs, removeKbDoc, setKbBaseVisibility, uploadKbDoc,
  type KbBase, type KbDocSummary,
} from '@superedu/sdk';
import BaseList from './components/BaseList.vue';
import DocWorkspace from './components/DocWorkspace.vue';

const ROLE = 'teacher' as const;
const bases = ref<KbBase[]>([]);
const docs = ref<KbDocSummary[]>([]);
const preview = ref<KbDocSummary | null>(null);
const activeBaseId = ref('');
const busy = ref(false);
const message = ref('');

const activeBase = computed(() => bases.value.find((b) => b.id === activeBaseId.value) ?? null);

async function loadBases(): Promise<void> {
  const data = await fetchKbBases(ROLE);
  bases.value = data.items;
  if (!activeBaseId.value && bases.value.length) activeBaseId.value = bases.value[0]?.id ?? '';
}

async function loadDocs(): Promise<void> {
  if (!activeBaseId.value) {
    docs.value = [];
    return;
  }
  const data = await fetchKbDocs(ROLE, activeBaseId.value);
  docs.value = data.items;
}

async function refresh(): Promise<void> {
  await loadBases();
  await loadDocs();
}

onMounted(() => {
  refresh().catch((err: Error) => { message.value = '读取知识库失败：' + err.message; });
});

async function pick(baseId: string): Promise<void> {
  activeBaseId.value = baseId;
  preview.value = null;
  await loadDocs();
}

async function toggle(base: KbBase): Promise<void> {
  busy.value = true;
  try {
    const next = base.visibility === 'public' ? 'private' : 'public';
    await setKbBaseVisibility(base.id, ROLE, next);
    await loadBases();
    message.value = next === 'public' ? '已公开：学生端现在可以检索到这个库' : '已收回：学生端不再能检索到这个库';
  } catch (err) {
    message.value = '修改可见性失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function createBase(input: { name: string; course?: string; visibility: 'public' | 'private' }): Promise<void> {
  busy.value = true;
  try {
    const data = await createKbBase({ role: ROLE, ...input });
    activeBaseId.value = data.base.id;
    await refresh();
    message.value = '已创建知识库：' + data.base.name;
  } catch (err) {
    message.value = '创建失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function upload(input: { title: string; text: string }): Promise<void> {
  busy.value = true;
  try {
    const data = await uploadKbDoc({ role: ROLE, baseId: activeBaseId.value, title: input.title, text: input.text });
    await refresh();
    message.value = '已入库：切分为 ' + data.chunks + ' 个检索块';
  } catch (err) {
    message.value = '上传失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function removeDoc(doc: KbDocSummary): Promise<void> {
  busy.value = true;
  try {
    await removeKbDoc(doc.id, ROLE);
    if (preview.value?.id === doc.id) preview.value = null;
    await loadDocs();
    message.value = '已删除：' + doc.title;
  } catch (err) {
    message.value = '删除失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.grid { display: grid; grid-template-columns: minmax(280px, 1fr) minmax(320px, 1.4fr); gap: var(--space-4); align-items: start; }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); margin-bottom: var(--space-2); }
@media (max-width: 960px) { .grid { grid-template-columns: 1fr; } }
</style>
`);

console.log('generator 31 part 1 (knowledge) done, files: ' + files.length);/* ───────────────── 教师端 · 产物中心 ───────────────── */

w('apps/teacher-web/src/features/artifacts/components/ArtifactPreview.vue', `<!-- 产物预览：文本类直接看内容，二进制类只给下载与原始链接，不做假预览 -->
<template>
  <AppCard :title="file ? file.name : '预览'">
    <p v-if="!file" class="hint">在左侧选择一个产物，这里显示内容或下载入口。</p>
    <template v-else>
      <p class="hint">{{ file.type.toUpperCase() }} · {{ file.size }} 字节 · {{ new Date(file.updatedAt).toLocaleString() }}</p>
      <pre v-if="text" class="preview">{{ text }}</pre>
      <p v-else-if="loading" class="hint">正在读取内容…</p>
      <p v-else class="hint">{{ error || '该类型不支持内联预览，请下载后查看。' }}</p>
      <div class="acts">
        <a class="link" :href="url" target="_blank" rel="noreferrer">在新标签打开原始文件</a>
        <a class="link" :href="url" :download="file.name">下载</a>
      </div>
    </template>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { AppCard } from '@superedu/ui';
import { artifactRawUrl, type ArtifactItem } from '@superedu/sdk';

const props = defineProps<{ file: ArtifactItem | null }>();
const TEXT_TYPES = ['md', 'json', 'csv', 'txt', 'html'];

const text = ref('');
const error = ref('');
const loading = ref(false);
const url = computed(() => (props.file ? artifactRawUrl(props.file.name) : ''));

watch(
  () => props.file?.name,
  async (name) => {
    text.value = '';
    error.value = '';
    if (!name || !props.file || !TEXT_TYPES.includes(props.file.type)) return;
    loading.value = true;
    try {
      const res = await fetch(artifactRawUrl(name));
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const raw = await res.text();
      // 只做只读展示，截断避免把大产物整个塞进页面
      text.value = raw.length > 4000 ? raw.slice(0, 4000) + String.fromCharCode(10) + '…（已截断，完整内容下载查看）' : raw;
    } catch (err) {
      error.value = '读取失败：' + (err as Error).message;
    } finally {
      loading.value = false;
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.preview { max-height: 320px; overflow: auto; padding: var(--space-2); font-size: var(--font-size-xs);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); white-space: pre-wrap; }
.acts { display: flex; gap: var(--space-3); margin-top: var(--space-2); }
.link { font-size: var(--font-size-xs); color: var(--color-primary); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); margin-bottom: var(--space-2); }
</style>
`);

w('apps/teacher-web/src/features/artifacts/ArtifactsView.vue', `<!-- 产物中心：Agent 与门禁产出的文件都在这里，先核验再复用 -->
<template>
  <AppPage title="产物中心" subtitle="课件网页、时间线文稿、汇总表格与讲解材料">
    <p v-if="message" class="hint">{{ message }}</p>
    <div class="grid">
      <AppCard title="产物列表">
        <div class="row">
          <input v-model="keyword" class="field" placeholder="按文件名筛选" />
          <select v-model="type" class="field field--select">
            <option value="">全部类型</option>
            <option v-for="t in types" :key="t" :value="t">{{ t.toUpperCase() }}</option>
          </select>
          <AppButton size="sm" variant="outline" :disabled="busy" @click="load">刷新</AppButton>
        </div>
        <ul class="list">
          <li v-for="file in shown" :key="file.name" class="item" :class="{ 'item--on': file.name === active?.name }">
            <button class="item__main" type="button" @click="active = file">
              <span class="item__name">{{ file.name }}</span>
              <span class="item__meta">{{ file.type.toUpperCase() }} · {{ file.size }} 字节 · {{ new Date(file.updatedAt).toLocaleString() }}</span>
            </button>
          </li>
        </ul>
        <p v-if="!items.length" class="hint">还没有产物：在教师工作台跑一次备课或课件任务，或到比赛页采集一次时间线。</p>
        <p v-else-if="!shown.length" class="hint">当前筛选没有匹配的产物。</p>
      </AppCard>
      <ArtifactPreview :file="active" />
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { AppButton, AppCard, AppPage } from '@superedu/ui';
import { fetchArtifacts, type ArtifactItem } from '@superedu/sdk';
import ArtifactPreview from './components/ArtifactPreview.vue';

const items = ref<ArtifactItem[]>([]);
const active = ref<ArtifactItem | null>(null);
const keyword = ref('');
const type = ref('');
const busy = ref(false);
const message = ref('');

const types = computed(() => [...new Set(items.value.map((i) => i.type))].sort());
const shown = computed(() => items.value.filter((i) =>
  (!type.value || i.type === type.value) && (!keyword.value.trim() || i.name.includes(keyword.value.trim()))));

async function load(): Promise<void> {
  busy.value = true;
  try {
    const data = await fetchArtifacts();
    items.value = data.items;
    if (!active.value && items.value.length) active.value = items.value[0] ?? null;
    message.value = '共 ' + items.value.length + ' 个产物';
  } catch (err) {
    message.value = '读取产物失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

onMounted(() => { load(); });
</script>

<style scoped>
.grid { display: grid; grid-template-columns: minmax(280px, 1fr) minmax(320px, 1.3fr); gap: var(--space-4); align-items: start; }
.row { display: flex; gap: var(--space-2); align-items: center; margin-bottom: var(--space-2); flex-wrap: wrap; }
.field { padding: var(--space-2); font-size: var(--font-size-sm); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text); }
.field:first-child { flex: 1; min-width: 140px; }
.list { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.item { border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.item--on { border-color: var(--color-primary); }
.item__main { width: 100%; display: grid; gap: 2px; padding: var(--space-2); text-align: left;
  background: none; border: 0; cursor: pointer; color: inherit; }
.item__name { font-size: var(--font-size-sm); word-break: break-all; }
.item__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
@media (max-width: 960px) { .grid { grid-template-columns: 1fr; } }
</style>
`);

console.log('generator 31 part 2 (artifacts) done, files: ' + files.length);/* ───────────────── 教师端 · 任务与空间 ───────────────── */

w('apps/teacher-web/src/features/tasks/components/TaskDetail.vue', `<!-- 任务详情：计划、产物、人工确认与取消；状态与事件由后端快照提供 -->
<template>
  <AppCard :title="task ? task.intent : '任务详情'">
    <p v-if="!task" class="hint">在左侧选择一条任务，查看计划、产物与需要确认的动作。</p>
    <template v-else>
      <p class="hint">
        {{ task.platform }} · 状态 {{ task.status }} · 模型 {{ task.model || '离线脚本模型' }}
        <template v-if="task.updatedAt"> · 更新 {{ new Date(task.updatedAt).toLocaleString() }}</template>
      </p>
      <ol class="plan">
        <li v-for="step in task.plan" :key="step.id" class="step" :class="'step--' + step.status">
          <span class="step__title">{{ step.title }}</span>
          <span class="step__status">{{ step.status }}</span>
          <span v-if="step.note" class="step__note">{{ step.note }}</span>
        </li>
      </ol>
      <ul v-if="task.artifacts.length" class="arts">
        <li v-for="art in task.artifacts" :key="art.url">
          <a class="link" :href="art.url" target="_blank" rel="noreferrer">{{ art.name || art.url }}</a>
        </li>
      </ul>
      <p v-if="task.approval" class="warn">该任务有一步需要人工确认：{{ task.approval.action }}</p>
      <div class="acts">
        <AppButton size="sm" variant="outline" :disabled="busy || !task.approval" @click="emit('approve')">同意并继续</AppButton>
        <AppButton size="sm" variant="outline" :disabled="busy || !task.approval" @click="emit('reject')">拒绝该动作</AppButton>
        <AppButton size="sm" variant="ghost" :disabled="busy || task.status !== 'running'" @click="emit('cancel')">取消任务</AppButton>
      </div>
      <pre v-if="task.summary" class="summary">{{ task.summary }}</pre>
    </template>
  </AppCard>
</template>

<script setup lang="ts">
import { AppButton, AppCard } from '@superedu/ui';
import type { TaskListItem } from '@superedu/sdk';

defineProps<{ task: TaskListItem | null; busy: boolean }>();
const emit = defineEmits<{ approve: []; reject: []; cancel: [] }>();
</script>

<style scoped>
.plan { display: grid; gap: var(--space-1); margin: 0 0 var(--space-2); padding-left: var(--space-4); }
.step { display: flex; gap: var(--space-2); align-items: baseline; font-size: var(--font-size-sm); }
.step__status { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.step__note { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.step--done .step__title { color: var(--color-text-secondary); }
.arts { margin: 0 0 var(--space-2); padding-left: var(--space-4); font-size: var(--font-size-xs); }
.link { color: var(--color-primary); }
.acts { display: flex; gap: var(--space-2); flex-wrap: wrap; margin-top: var(--space-2); }
.warn { font-size: var(--font-size-xs); color: var(--color-warning, var(--color-text)); }
.summary { margin-top: var(--space-2); padding: var(--space-2); font-size: var(--font-size-xs);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); white-space: pre-wrap; }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); margin-bottom: var(--space-2); }
</style>
`);

w('apps/teacher-web/src/features/tasks/TasksView.vue', `<!-- 任务与空间：任务列表 + 详情 + 人工确认；列表为空时明确说明，不放假数据 -->
<template>
  <AppPage title="任务与空间" subtitle="Agent 任务的计划、产物与需要人工确认的动作">
    <p v-if="message" class="hint">{{ message }}</p>
    <div class="grid">
      <AppCard title="任务列表">
        <div class="row">
          <select v-model="status" class="field">
            <option value="">全部状态</option>
            <option value="running">进行中</option>
            <option value="done">已完成</option>
            <option value="failed">失败</option>
            <option value="cancelled">已取消</option>
          </select>
          <AppButton size="sm" variant="outline" :disabled="busy" @click="load">刷新</AppButton>
        </div>
        <ul class="list">
          <li v-for="task in shown" :key="task.id" class="item" :class="{ 'item--on': task.id === activeId }">
            <button class="item__main" type="button" @click="open(task.id)">
              <span class="item__name">{{ task.intent || task.prompt.slice(0, 40) }}</span>
              <span class="item__meta">{{ task.platform }} · {{ task.status }} · {{ task.artifacts.length }} 个产物</span>
            </button>
          </li>
        </ul>
        <p v-if="!items.length" class="hint">还没有任务：到「教学 Agent」提交一次备课或课件需求后，这里会出现完整轨迹。</p>
        <p v-else-if="!shown.length" class="hint">当前筛选没有任务。</p>
      </AppCard>
      <TaskDetail :task="detail" :busy="busy" @approve="decide('approve')" @reject="decide('reject')" @cancel="cancel" />
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { AppButton, AppCard, AppPage } from '@superedu/ui';
import { cancelTaskRun, decideTaskApproval, fetchTaskSnapshot, fetchTasks, type TaskListItem } from '@superedu/sdk';
import TaskDetail from './components/TaskDetail.vue';

const items = ref<TaskListItem[]>([]);
const detail = ref<TaskListItem | null>(null);
const activeId = ref('');
const status = ref('');
const busy = ref(false);
const message = ref('');

const shown = computed(() => items.value.filter((t) => !status.value || t.status === status.value));

async function load(): Promise<void> {
  busy.value = true;
  try {
    const data = await fetchTasks();
    items.value = data.items;
    message.value = '共 ' + items.value.length + ' 条任务';
    if (activeId.value) await open(activeId.value);
  } catch (err) {
    message.value = '读取任务失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function open(taskId: string): Promise<void> {
  activeId.value = taskId;
  try {
    detail.value = await fetchTaskSnapshot(taskId);
  } catch (err) {
    message.value = '读取任务详情失败：' + (err as Error).message;
  }
}

async function decide(decision: 'approve' | 'reject'): Promise<void> {
  const approval = detail.value?.approval;
  if (!approval || !detail.value) return;
  busy.value = true;
  try {
    await decideTaskApproval(detail.value.id, approval.approvalId, decision);
    message.value = decision === 'approve' ? '已同意该动作' : '已拒绝该动作';
    await load();
  } catch (err) {
    message.value = '确认失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function cancel(): Promise<void> {
  if (!detail.value) return;
  busy.value = true;
  try {
    await cancelTaskRun(detail.value.id);
    message.value = '已请求取消任务';
    await load();
  } catch (err) {
    message.value = '取消失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

onMounted(() => { load(); });
</script>

<style scoped>
.grid { display: grid; grid-template-columns: minmax(280px, 1fr) minmax(320px, 1.3fr); gap: var(--space-4); align-items: start; }
.row { display: flex; gap: var(--space-2); align-items: center; margin-bottom: var(--space-2); }
.field { padding: var(--space-2); font-size: var(--font-size-sm); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text); }
.list { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.item { border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.item--on { border-color: var(--color-primary); }
.item__main { width: 100%; display: grid; gap: 2px; padding: var(--space-2); text-align: left;
  background: none; border: 0; cursor: pointer; color: inherit; }
.item__name { font-size: var(--font-size-sm); }
.item__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
@media (max-width: 960px) { .grid { grid-template-columns: 1fr; } }
</style>
`);

console.log('generator 31 part 3 (tasks) done, files: ' + files.length);/* ───────────────── 学生端 · 我的课堂 ───────────────── */

w('apps/student-web/src/features/classroom/ClassroomView.vue', `<!-- 我的课堂：按课程聚合教师公开的知识库与文档；未公开的库不会出现在这里 -->
<template>
  <AppPage title="我的课堂" subtitle="按课程查看老师公开的资料，并直接进入助学对话">
    <p v-if="message" class="hint">{{ message }}</p>

    <AppCard title="课程资料">
      <div class="row">
        <input v-model="keyword" class="field" placeholder="搜索课程或库名" />
        <AppButton size="sm" variant="outline" :disabled="busy" @click="load">刷新</AppButton>
      </div>
      <ul class="courses">
        <li v-for="group in groups" :key="group.course" class="course">
          <div class="course__head">
            <span class="course__name">{{ group.course }}</span>
            <span class="course__meta">{{ group.bases.length }} 个资料库 · {{ group.docCount }} 份文档</span>
          </div>
          <ul class="bases">
            <li v-for="base in group.bases" :key="base.id" class="base">
              <button class="base__main" type="button" @click="toggle(base.id)">
                <span class="base__name">{{ base.name }}</span>
                <span class="base__meta">{{ base.expanded ? '收起文档' : '查看 ' + base.docs.length + ' 份文档' }}</span>
              </button>
              <ul v-if="base.expanded" class="docs">
                <li v-for="doc in base.docs" :key="doc.id" class="doc">
                  <span class="doc__title">{{ doc.title }}</span>
                  <span class="doc__meta">{{ doc.size }} 字</span>
                </li>
              </ul>
            </li>
          </ul>
        </li>
      </ul>
      <p v-if="!groups.length" class="hint">老师还没有公开课程资料。可以先到「助学对话」用你自己的资料提问。</p>
    </AppCard>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { AppButton, AppCard, AppPage } from '@superedu/ui';
import { fetchKbBases, fetchKbDocs, type KbBase, type KbDocSummary } from '@superedu/sdk';

const ROLE = 'student' as const;
const keyword = ref('');
const busy = ref(false);
const message = ref('');
const bases = ref<KbBase[]>([]);
const docs = ref<Record<string, KbDocSummary[]>>({});
const open = ref<Record<string, boolean>>({});

const groups = computed(() => {
  const kw = keyword.value.trim();
  const visible = bases.value.filter((b) => !kw || b.name.includes(kw) || (b.course ?? '').includes(kw));
  const byCourse = new Map<string, KbBase[]>();
  for (const base of visible) {
    const course = base.course || '其他资料';
    byCourse.set(course, [...(byCourse.get(course) ?? []), base]);
  }
  return [...byCourse.entries()].map(([course, list]) => ({
    course,
    bases: list.map((b) => ({ ...b, docs: docs.value[b.id] ?? [], expanded: Boolean(open.value[b.id]) })),
    docCount: list.reduce((sum, b) => sum + (docs.value[b.id]?.length ?? 0), 0),
  }));
});

async function load(): Promise<void> {
  busy.value = true;
  try {
    const data = await fetchKbBases(ROLE);
    bases.value = data.items;
    // 加载时就取回每个可见库的文档清单：列表上的「N 份文档」必须是真实数字，不能等展开才算
    const pairs = await Promise.all(data.items.map(async (base) => {
      const res = await fetchKbDocs(ROLE, base.id);
      return [base.id, res.items] as const;
    }));
    docs.value = Object.fromEntries(pairs);
    const total = pairs.reduce((sum, [, list]) => sum + list.length, 0);
    message.value = '可见资料库 ' + data.items.length + ' 个 · 文档 ' + total + ' 份';
  } catch (err) {
    message.value = '读取课程资料失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

function toggle(baseId: string): void {
  open.value = { ...open.value, [baseId]: !open.value[baseId] };
}

onMounted(() => { load(); });
</script>

<style scoped>
.row { display: flex; gap: var(--space-2); align-items: center; margin-bottom: var(--space-3); }
.field { flex: 1; padding: var(--space-2); font-size: var(--font-size-sm); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text); }
.courses { display: grid; gap: var(--space-3); margin: 0; padding: 0; list-style: none; }
.course { border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: var(--space-2); }
.course__head { display: flex; align-items: baseline; gap: var(--space-2); margin-bottom: var(--space-2); }
.course__name { font-size: var(--font-size-sm); }
.course__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.bases { display: grid; gap: var(--space-1); margin: 0; padding: 0; list-style: none; }
.base__main { width: 100%; display: grid; gap: 2px; padding: var(--space-1) var(--space-2); text-align: left;
  background: none; border: 0; cursor: pointer; color: inherit; }
.base__name { font-size: var(--font-size-sm); }
.base__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.docs { margin: var(--space-1) 0 0 var(--space-4); padding: 0; list-style: none; display: grid; gap: 2px; }
.doc { display: flex; gap: var(--space-2); align-items: baseline; }
.doc__title { font-size: var(--font-size-xs); }
.doc__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); margin-bottom: var(--space-2); }
</style>
`);

console.log('generator 31 done, files: ' + files.length);