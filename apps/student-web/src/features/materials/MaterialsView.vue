<template>
  <AppPage :title="PAGE_TITLE" :description="PAGE_DESC">
    <template #actions><AppTag tone="neutral">{{ stats.docs }} 篇 · {{ stats.chunks }} 片段</AppTag></template>
    <div class="layout">
      <div class="layout__main">
        <AppCard title="上传资料" description="上传后可立刻被「学习对话」和「可视化讲解」检索到，用于引用式讲解。">
          <MaterialForm :busy="busy" :message="message" @submit="upload" />
        </AppCard>
        <AppCard title="验证检索" description="上传完立刻搜一下：能命中说明已经进入你的可检索范围。">
          <div class="probe">
            <input v-model="probeQuery" class="probe__input" placeholder="输入刚上传资料里的关键词" @keyup.enter="probe" />
            <AppButton size="sm" variant="soft" @click="probe">检索试试</AppButton>
          </div>
          <ul v-if="probeHits.length" class="hits">
            <li v-for="(hit, i) in probeHits" :key="hit.docId + String(i)">
              <span class="hits__doc">{{ hit.docTitle }}</span>
              <span class="hits__snip">{{ hit.snippet }}</span>
            </li>
          </ul>
          <p v-else class="probe__hint">{{ probeMessage }}</p>
        </AppCard>
      </div>
      <aside class="layout__side">
        <AppCard title="我的资料">
          <ul class="docs">
            <li v-for="doc in mine" :key="doc.id">
              <span class="docs__title">{{ doc.title }}</span>
              <span class="docs__meta">{{ doc.size }} 字符</span>
            </li>
          </ul>
          <p v-if="!mine.length" class="docs__empty">还没有上传过资料。</p>
        </AppCard>
        <AppCard title="课程公开资料">
          <ul class="docs">
            <li v-for="doc in publicDocs" :key="doc.id">
              <span class="docs__title">{{ doc.title }}</span>
              <span class="docs__meta">{{ doc.mime }}</span>
            </li>
          </ul>
          <p v-if="!publicDocs.length" class="docs__empty">教师公开的资料会出现在这里。</p>
        </AppCard>
      </aside>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { Citation } from '@superedu/sdk';
import { AppButton, AppCard, AppPage, AppTag } from '@superedu/ui';
import { fetchKbBases, fetchKbDocs, searchKb, uploadMaterial, type KbDoc, type KbStats } from '../../app/api-client.ts';
import MaterialForm from './components/MaterialForm.vue';

const PAGE_TITLE = '我的资料';
const PAGE_DESC = '把你手上的讲义、笔记、课件文字上传成可检索资料；AI 只用你可见的资料回答你。';

const docs = ref<KbDoc[]>([]);
const stats = ref<KbStats>({ bases: 0, docs: 0, chunks: 0 });
const busy = ref(false);
const message = ref('');
const probeQuery = ref('');
const probeHits = ref<Citation[]>([]);
const probeMessage = ref('检索结果会显示在这里。');

const mine = computed(() => docs.value.filter((d) => d.baseId.startsWith('kb-mine-')));
const publicDocs = computed(() => docs.value.filter((d) => !d.baseId.startsWith('kb-mine-')));

async function refresh(): Promise<void> {
  try {
    const bases = await fetchKbBases();
    stats.value = bases.stats;
  } catch { /* 后端未启动时保持空状态 */ }
  try {
    const list = await fetchKbDocs();
    docs.value = list.items;
  } catch { /* 同上 */ }
}

async function upload(payload: { title: string; text: string; mime: string }): Promise<void> {
  busy.value = true;
  message.value = '';
  try {
    const result = await uploadMaterial(payload);
    message.value = '已解析为 ' + result.chunks + ' 个片段，归入「我的学习资料」（仅本人可见）';
    await refresh();
  } catch (err) {
    message.value = '上传失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    busy.value = false;
  }
}

async function probe(): Promise<void> {
  const query = probeQuery.value.trim();
  if (!query) return;
  try {
    const res = await searchKb(query);
    probeHits.value = res.items;
    probeMessage.value = res.items.length ? '' : '没有命中：换个更贴近原文的词语再试。';
  } catch (err) {
    probeMessage.value = '检索失败：' + (err instanceof Error ? err.message : String(err));
  }
}

onMounted(refresh);
</script>

<style scoped>
.layout { display: grid; grid-template-columns: minmax(0, 2fr) minmax(280px, 1fr); gap: var(--space-6); align-items: start; }
@media (max-width: 1080px) { .layout { grid-template-columns: minmax(0, 1fr); } }
.layout__main { display: grid; gap: var(--space-4); min-width: 0; }
.layout__side { display: grid; gap: var(--space-4); min-width: 0; }
.probe { display: flex; gap: var(--space-2); flex-wrap: wrap; align-items: center; }
.probe__input { flex: 1; min-width: 160px; padding: var(--space-2) var(--space-3); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); font: inherit; }
.probe__hint { margin-top: var(--space-2); font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.hits { margin-top: var(--space-3); display: grid; gap: var(--space-2); }
.hits li { display: grid; gap: 2px; padding: var(--space-2) var(--space-3); background: var(--color-surface-subtle); border-radius: var(--radius-sm); }
.hits__doc { font-size: var(--font-size-sm); }
.hits__snip { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.docs { display: grid; gap: var(--space-2); }
.docs li { display: grid; gap: 2px; }
.docs__title { font-size: var(--font-size-sm); }
.docs__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.docs__empty { font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
</style>
