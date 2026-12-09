/**
 * 脚手架生成器 23 · 比赛 Agent 工作台（M4 UI）
 * 界面只呈现「有证据的节点」：每条都带原文片段与来源，抽不到就显示未抽到，不用占位内容填充。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = process.cwd();
const files = [];
const w = (rel, content) => {
  files.push(rel);
  const p = join(ROOT, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content.replace(/\r?\n/g, '\n'), 'utf8');
};
const F = 'apps/teacher-web/src/features/competition/';

/* ---------------------------------------------------------- SourcePanel.vue */
w(F + 'components/SourcePanel.vue', `<!-- 信息源面板：登记官方页面或粘贴官方原文；采集状态与失败原因直接可见 -->
<template>
  <AppCard title="信息源">
    <p class="hint">支持两类源：官方页面 URL（只读抓取）与官方原文粘贴（网络受限时使用）。采集只读取公开内容，写入工作区用于展示。</p>
    <ul class="list">
      <li v-for="item in sources" :key="item.id" class="list__item">
        <div class="list__body">
          <span class="list__name">{{ item.name }}</span>
          <span class="list__meta">
            {{ item.kind === 'http' ? '官方页面' : '登记原文' }} · {{ statusText(item) }}
          </span>
          <a v-if="item.url" class="list__url" :href="item.url" target="_blank" rel="noreferrer">{{ item.url }}</a>
          <span v-if="item.lastError" class="list__err">采集失败：{{ item.lastError }}</span>
        </div>
        <AppButton size="sm" variant="outline" :disabled="busy" @click="emit('collect', item.id)">采集</AppButton>
      </li>
    </ul>
    <p v-if="!sources.length" class="hint">还没有信息源：请登记赛事官网页面，或把官方通知原文粘贴到下面。</p>

    <details class="add" open>
      <summary>登记信息源</summary>
      <div class="add__row">
        <input v-model="kind" type="radio" value="http" id="src-http" /><label for="src-http">官方页面</label>
        <input v-model="kind" type="radio" value="local" id="src-local" /><label for="src-local">粘贴原文</label>
      </div>
      <input v-model="name" class="add__input" placeholder="源名称，例如 全国职业院校技能大赛 · 官网通知" />
      <input v-if="kind === 'http'" v-model="url" class="add__input" placeholder="https:// 官方页面地址" />
      <textarea v-else v-model="text" class="add__text" rows="6" placeholder="粘贴官方通知/规程原文（不少于 20 字，含日期与报名、材料、比赛、公示等关键节点）"></textarea>
      <div class="add__acts">
        <AppButton size="sm" :disabled="busy || !name.trim()" @click="save">保存信息源</AppButton>
        <span v-if="message" class="add__msg">{{ message }}</span>
      </div>
    </details>
  </AppCard>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { AppButton, AppCard } from '@superedu/ui';
import type { CompSource } from '../../../app/api-client.ts';

defineProps<{ sources: CompSource[]; busy: boolean }>();
const emit = defineEmits<{
  add: [payload: { name: string; kind: 'http' | 'local'; url?: string; text?: string }];
  collect: [sourceId: string];
}>();

const kind = ref<'http' | 'local'>('http');
const name = ref('');
const url = ref('');
const text = ref('');
const message = ref('');

function statusText(item: CompSource): string {
  if (item.lastStatus === 'never') return '尚未采集';
  if (item.lastStatus === 'failed') return '采集失败';
  return '最近采集 ' + (item.lastRunAt ? item.lastRunAt.slice(0, 16).replace('T', ' ') : '') + ' · ' + item.nodeCount + ' 节点';
}

function save(): void {
  const payload: { name: string; kind: 'http' | 'local'; url?: string; text?: string } = { name: name.value.trim(), kind: kind.value };
  if (kind.value === 'http') payload.url = url.value.trim();
  else payload.text = text.value;
  emit('add', payload);
  message.value = '已提交登记：' + payload.name;
  name.value = '';
  url.value = '';
  text.value = '';
}
</script>

<style scoped>
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.list { display: grid; gap: var(--space-2); margin: var(--space-2) 0; padding: 0; list-style: none; }
.list__item { display: flex; align-items: flex-start; gap: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.list__body { flex: 1; display: grid; gap: 2px; min-width: 0; }
.list__name { font-size: var(--font-size-sm); }
.list__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.list__url { font-size: var(--font-size-xs); color: var(--color-primary); word-break: break-all; }
.list__err { font-size: var(--font-size-xs); color: var(--color-danger); }
.add { font-size: var(--font-size-sm); }
.add__row { display: flex; align-items: center; gap: var(--space-2); margin: var(--space-2) 0; font-size: var(--font-size-xs); }
.add__input, .add__text { width: 100%; margin-bottom: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text); }
.add__text { font-family: var(--font-family-mono); font-size: var(--font-size-xs); }
.add__acts { display: flex; align-items: center; gap: var(--space-3); }
.add__msg { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
`);

/* -------------------------------------------------------- TimelinePanel.vue */
w(F + 'components/TimelinePanel.vue', `<!-- 赛程时间线：按规程/报名/材料/比赛/公示分组，「未精确到天」节点单独提示待核对 -->
<template>
  <AppCard title="赛程时间线">
    <div class="filters">
      <button v-for="group in GROUPS" :key="group" type="button" class="filters__btn"
        :class="{ 'filters__btn--on': group === active }" @click="active = group">
        {{ group }}<span class="filters__count">{{ groups[group] ?? 0 }}</span>
      </button>
    </div>

    <p v-if="needsReview" class="warn">有 {{ needsReview }} 条节点原文只给出「年+月」或「月+日」级日期、未精确到天，已标注待核对，发布前请以官方文件为准。</p>

    <AppTimeline :items="items" empty="当前分组还没有可确认节点：请先登记信息源并采集，未公布的安排不会被推测。" />

    <details v-if="filtered.length" class="raw">
      <summary>查看节点来源与原文证据</summary>
      <ul class="raw__list">
        <li v-for="node in filtered" :key="node.id" class="raw__item">
          <span class="raw__head">{{ node.date ?? node.dateText }} · {{ node.category }} · {{ node.sourceName }}（{{ confidenceText(node.confidence) }}）</span>
          <span class="raw__evidence">{{ node.evidence }}</span>
          <a v-if="node.sourceUrl" class="raw__url" :href="node.sourceUrl" target="_blank" rel="noreferrer">打开来源</a>
        </li>
      </ul>
    </details>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { AppCard, AppTimeline } from '@superedu/ui';
import type { CompNode } from '../../../app/api-client.ts';

const props = defineProps<{ nodes: CompNode[]; groups: Record<string, number>; needsReview: number }>();

const GROUPS = ['规程', '报名', '材料', '比赛', '公示', '其他'];
const active = ref('报名');

const filtered = computed(() => props.nodes.filter((n) => n.category === active.value));
const items = computed<Array<{ title: string; meta: string; tone: 'info' | 'success' | 'warning' }>>(() => filtered.value.map((n) => ({
  title: (n.date ?? n.dateText + '（日期需核对）') + ' · ' + n.title,
  meta: n.category + ' · 来源：' + n.sourceName,
  tone: n.date ? (n.confidence === 'high' ? 'success' : 'info') : 'warning',
})));

function confidenceText(level: CompNode['confidence']): string {
  return level === 'high' ? '日期完整' : level === 'medium' ? '缺年份' : '信息不足';
}
</script>

<style scoped>
.filters { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-bottom: var(--space-3); }
.filters__btn { display: inline-flex; align-items: center; gap: 4px; padding: 3px var(--space-3);
  border: 1px solid var(--color-border); border-radius: 999px; background: var(--color-surface);
  color: var(--color-text-secondary); font-size: var(--font-size-xs); cursor: pointer; }
.filters__btn--on { border-color: var(--color-primary); color: var(--color-primary); background: var(--color-primary-soft); }
.filters__count { color: var(--color-text-tertiary); }
.warn { margin-bottom: var(--space-2); font-size: var(--font-size-xs); color: var(--color-warning); }
.raw { margin-top: var(--space-3); font-size: var(--font-size-sm); }
.raw__list { display: grid; gap: var(--space-2); margin: var(--space-2) 0 0; padding: 0; list-style: none; }
.raw__item { display: grid; gap: 2px; padding: var(--space-2); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); }
.raw__head { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.raw__evidence { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.raw__url { font-size: var(--font-size-xs); color: var(--color-primary); }
</style>
`);

console.log('generator 23 (competition ui) part 1 done, files: ' + files.length);/* ------------------------------------------------------------ FilePanel.vue */
w(F + 'components/FilePanel.vue', `<!-- 文件中心：官方规程/名单的在线预览与下载，保留 SHA-256 便于核对「拿的是不是同一份」 -->
<template>
  <AppCard title="文件中心">
    <p class="hint">文本类文件（md/txt/csv）可直接预览；pdf/office 文件走下载，浏览器不内联渲染，避免看起来像已核对。</p>
    <ul class="files">
      <li v-for="file in files" :key="file.name" class="files__item">
        <div class="files__body">
          <span class="files__name">{{ file.name }}</span>
          <span class="files__meta">{{ sizeLabel(file.size) }} · SHA-256 {{ file.sha256.slice(0, 12) }}…</span>
        </div>
        <a class="files__act" :href="url(file.name)" target="_blank" rel="noreferrer">预览/下载</a>
      </li>
    </ul>
    <p v-if="!files.length" class="hint">还没有官方文件：可在下方粘贴文本类原文保存，或由管理员把 pdf/office 原件放入工作区文件目录后刷新。</p>

    <details v-if="remote.length" class="remote">
      <summary>采集时发现的远程附件（{{ remote.length }}）</summary>
      <ul class="remote__list">
        <li v-for="item in remote" :key="item.url" class="remote__item">
          <span>{{ item.name }}</span>
          <span class="remote__meta">{{ item.status === 'downloaded' ? '已下载' : item.status === 'pending' ? '待人工处理' : '下载失败' }}{{ item.error ? ' · ' + item.error : '' }}</span>
        </li>
      </ul>
    </details>

    <details class="upload">
      <summary>保存一份官方文本文件</summary>
      <input v-model="name" class="upload__input" placeholder="文件名，例如 2026年赛项规程.md" />
      <textarea v-model="text" class="upload__text" rows="6" placeholder="粘贴官方文件正文"></textarea>
      <div class="upload__acts">
        <AppButton size="sm" :disabled="!name.trim() || !text.trim()" @click="save">保存文件</AppButton>
        <span class="hint">保存后可在文件中心预览与下载，SHA-256 用于核对版本。</span>
      </div>
    </details>
  </AppCard>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { AppButton, AppCard } from '@superedu/ui';
import type { CompFile, CompRemoteFile } from '../../../app/api-client.ts';
import { compFileUrl } from '../../../app/api-client.ts';

defineProps<{ files: CompFile[]; remote: CompRemoteFile[] }>();
const emit = defineEmits<{ upload: [payload: { name: string; text: string }] }>();

const name = ref('');
const text = ref('');

function sizeLabel(size: number): string {
  if (size < 1024) return size + ' B';
  if (size < 1024 * 1024) return Math.round(size / 1024) + ' KB';
  return (size / 1024 / 1024).toFixed(1) + ' MB';
}

function url(fileName: string): string {
  return compFileUrl(fileName);
}

function save(): void {
  emit('upload', { name: name.value.trim(), text: text.value });
  name.value = '';
  text.value = '';
}
</script>

<style scoped>
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.files { display: grid; gap: var(--space-2); margin: var(--space-2) 0; padding: 0; list-style: none; }
.files__item { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.files__body { flex: 1; display: grid; gap: 2px; min-width: 0; }
.files__name { font-size: var(--font-size-sm); word-break: break-all; }
.files__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.files__act { font-size: var(--font-size-xs); color: var(--color-primary); }
.remote, .upload { margin-top: var(--space-2); font-size: var(--font-size-sm); }
.remote__list { display: grid; gap: 4px; margin: var(--space-2) 0 0; padding: 0; list-style: none; font-size: var(--font-size-xs); }
.remote__item { display: flex; justify-content: space-between; gap: var(--space-2); }
.remote__meta { color: var(--color-text-tertiary); }
.upload__input, .upload__text { width: 100%; margin: var(--space-2) 0; padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text); }
.upload__text { font-family: var(--font-family-mono); font-size: var(--font-size-xs); }
.upload__acts { display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
</style>
`);

/* -------------------------------------------------------- CompetitionView.vue */
w(F + 'CompetitionView.vue', `<!-- 比赛 Agent 工作台：信息源 → 采集 → 时间线/赛程线 → 文件中心；每条信息都带来源与原文证据 -->
<template>
  <AppPage :title="PAGE_TITLE" :description="PAGE_DESC">
    <template #actions>
      <AppTag :tone="busy ? 'primary' : 'neutral'">{{ busy ? '采集中' : statusText }}</AppTag>
      <AppButton size="sm" :disabled="busy || !sources.length" @click="runCollect()">采集全部</AppButton>
    </template>

    <p v-if="error" class="banner">{{ error }}</p>
    <p v-if="notice" class="notice">{{ notice }}</p>

    <div class="layout">
      <div class="layout__main">
        <SourcePanel :sources="sources" :busy="busy" @add="onAdd" @collect="runCollect" />
        <TimelinePanel :nodes="nodes" :groups="groups" :needs-review="needsReview" />
      </div>
      <aside class="layout__side">
        <AppCard title="采集概览">
          <ul class="stats">
            <li><span>信息源</span><strong>{{ sources.length }}</strong></li>
            <li><span>可确认节点</span><strong>{{ nodes.length }}</strong></li>
            <li><span>待确认年份</span><strong>{{ needsReview }}</strong></li>
            <li><span>上次采集</span><strong>{{ lastRunAt ? lastRunAt.slice(0, 16).replace('T', ' ') : '未采集' }}</strong></li>
          </ul>
          <p class="hint">最近一次采集结果：{{ runText }}</p>
        </AppCard>
        <FilePanel :files="files" :remote="remote" @upload="onUpload" />
      </aside>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { AppButton, AppCard, AppPage, AppTag } from '@superedu/ui';
import {
  addCompSource, collectCompSources, fetchCompFiles, fetchCompSources, fetchCompTimeline, uploadCompFile,
  type CompFile, type CompNode, type CompRemoteFile, type CompSource,
} from '../../app/api-client.ts';
import FilePanel from './components/FilePanel.vue';
import SourcePanel from './components/SourcePanel.vue';
import TimelinePanel from './components/TimelinePanel.vue';

const PAGE_TITLE = '比赛 Agent · 赛事信息中枢';
const PAGE_DESC = '登记官方页面或粘贴官方原文 → 采集抽取带证据的赛程节点 → 生成时间线/赛程线 → 规程文件预览下载；抽不到就如实显示缺口。';

const sources = ref<CompSource[]>([]);
const nodes = ref<CompNode[]>([]);
const groups = ref<Record<string, number>>({});
const needsReview = ref(0);
const lastRunAt = ref<string | null>(null);
const files = ref<CompFile[]>([]);
const remote = ref<CompRemoteFile[]>([]);
const busy = ref(false);
const error = ref('');
const notice = ref('');
const runText = ref('尚未执行采集');

const statusText = computed(() => (sources.value.length ? '已登记 ' + sources.value.length + ' 个源' : '待登记信息源'));

async function refresh(): Promise<void> {
  const [src, timeline, fileList] = await Promise.all([fetchCompSources(), fetchCompTimeline(), fetchCompFiles()]);
  sources.value = src.items;
  lastRunAt.value = src.lastRunAt;
  nodes.value = timeline.nodes;
  groups.value = timeline.groups;
  needsReview.value = timeline.needsReview;
  files.value = fileList.items;
  remote.value = fileList.remote;
}

async function runCollect(sourceId?: string): Promise<void> {
  busy.value = true;
  error.value = '';
  notice.value = '';
  try {
    const result = await collectCompSources({ ...(sourceId ? { sourceId } : {}), withFiles: true });
    runText.value = '成功 ' + result.okSources + ' 个源，新增 ' + result.addedNodes + ' 个节点' +
      (result.failedSources ? '，失败 ' + result.failedSources + ' 个源（详见信息源列表）' : '') +
      (result.addedAttachments ? '，下载附件 ' + result.addedAttachments + ' 个' : '');
    if (!result.okSources) error.value = '本轮所有信息源都采集失败：请检查网络或地址后重试，暂无新数据。';
    await refresh();
  } catch (err) {
    error.value = '采集请求失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    busy.value = false;
  }
}

async function onAdd(payload: { name: string; kind: 'http' | 'local'; url?: string; text?: string }): Promise<void> {
  error.value = '';
  try {
    await addCompSource(payload);
    notice.value = '已登记信息源：' + payload.name + '，点「采集」即可抓取并抽取节点。';
    await refresh();
  } catch (err) {
    error.value = '登记失败：' + (err instanceof Error ? err.message : String(err));
  }
}

async function onUpload(payload: { name: string; text: string }): Promise<void> {
  error.value = '';
  try {
    const saved = await uploadCompFile(payload.name, payload.text);
    notice.value = '文件已保存：' + saved.name + '（SHA-256 ' + saved.sha256.slice(0, 12) + '…）';
    await refresh();
  } catch (err) {
    error.value = '文件保存失败：' + (err instanceof Error ? err.message : String(err));
  }
}

onMounted(async () => {
  try {
    await refresh();
  } catch (err) {
    error.value = '加载失败：' + (err instanceof Error ? err.message : String(err)) + '（请确认服务已启动：npm run dev:api）';
  }
});
</script>

<style scoped>
.layout { display: grid; grid-template-columns: minmax(0, 2fr) minmax(280px, 1fr); gap: var(--space-6); align-items: start; }
@media (max-width: 1080px) { .layout { grid-template-columns: minmax(0, 1fr); } }
.layout__main { display: grid; gap: var(--space-4); min-width: 0; }
.layout__side { display: grid; gap: var(--space-4); position: sticky; top: var(--space-4); }
.banner { padding: var(--space-3); border-radius: var(--radius-sm); background: var(--color-code-bg);
  color: var(--color-danger); font-size: var(--font-size-sm); }
.notice { padding: var(--space-3); border-radius: var(--radius-sm); background: var(--color-primary-soft);
  color: var(--color-text); font-size: var(--font-size-sm); }
.stats { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.stats li { display: flex; justify-content: space-between; font-size: var(--font-size-sm); }
.stats span { color: var(--color-text-secondary); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
`);

console.log('generator 23 (competition ui) done, files: ' + files.length);