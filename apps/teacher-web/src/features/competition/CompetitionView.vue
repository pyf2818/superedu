<!-- 比赛 Agent 工作台：信息源 → 采集 → 时间线/赛程线 → 文件中心；每条信息都带来源与原文证据 -->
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
