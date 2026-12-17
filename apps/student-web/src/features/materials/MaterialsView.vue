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
              <button type="button" class="docs__act" @click="openDoc(doc)">查看</button>
              <button type="button" class="docs__act" @click="drop(doc)">删除</button>
            </li>
          </ul>
          <p v-if="!mine.length" class="docs__empty">还没有上传过资料。</p>
        </AppCard>
        <AppCard title="课程公开资料">
          <ul class="docs">
            <li v-for="doc in publicDocs" :key="doc.id">
              <span class="docs__title">{{ doc.title }}</span>
              <span class="docs__meta">{{ doc.mime }}</span>
              <button type="button" class="docs__act" @click="openDoc(doc)">查看</button>
            </li>
          </ul>
          <p v-if="!publicDocs.length" class="docs__empty">教师公开的资料会出现在这里。</p>
        </AppCard>
      </aside>
    </div>

    <!-- 右侧抽屉：看这份资料的完整内容（自己上传的与课程公开的都一样） -->
    <div v-if="preview" class="pv" role="dialog" aria-label="资料预览">
      <div class="pv__mask" @click="preview = null" />
      <aside class="pv__panel" :style="{ width: 'min(' + panelPx + 'px, 94vw)' }">
        <PaneResizeHandle
          v-model:width="panelPx"
          class="pv__handle"
          storage-key="superedu:student-material-preview-width"
          :min="360"
          :max="860"
          :initial="560"
          edge="left"
          label="调整资料预览宽度"
        />
        <header class="pv__head">
          <strong class="pv__title">{{ preview.title }}</strong>
          <button type="button" class="pv__x" title="关闭" @click="preview = null">×</button>
        </header>
        <p v-if="previewLoading" class="pv__tip">正在读取全文…</p>
        <p v-else-if="previewNote" class="pv__tip">{{ previewNote }}</p>
        <div v-else-if="isMarkdown" class="pv__md"><MarkdownBody :text="preview.text" /></div>
        <pre v-else class="pv__text">{{ preview.text }}</pre>
      </aside>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { Citation } from '@superedu/sdk';
import { AppButton, AppCard, AppPage, AppTag, PaneResizeHandle, MarkdownBody } from '@superedu/ui';
import { fetchKbBases, fetchKbDoc, fetchKbDocs, removeKbDoc, searchKb, uploadMaterial, type KbDoc, type KbStats } from '../../app/api-client.ts';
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

const preview = ref<{ title: string; text: string } | null>(null);
const isMarkdown = computed(() => /\.(md|markdown)$/i.test(preview.value?.title ?? ''));
const panelPx = ref(560);
const previewLoading = ref(false);
const previewNote = ref('');

async function openDoc(doc: KbDoc): Promise<void> {
  preview.value = { title: doc.title, text: '' };
  previewNote.value = '';
  previewLoading.value = true;
  try {
    const res = await fetchKbDoc(doc.id);
    if (preview.value?.title !== doc.title) return;
    preview.value = { title: res.doc.title, text: res.doc.text || '' };
    if (!res.doc.text) previewNote.value = '这份资料没有可显示的文本内容。';
  } catch (err) {
    previewNote.value = '读取失败：' + (err as Error).message;
  } finally {
    previewLoading.value = false;
  }
}

async function drop(doc: KbDoc): Promise<void> {
  busy.value = true;
  try {
    await removeKbDoc(doc.id);
    message.value = '已删除：' + doc.title;
    await refresh();
  } finally {
    busy.value = false;
  }
}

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
.docs__act { margin-left: 6px; padding: 0 4px; font-size: 11px; color: var(--color-text-tertiary); background: transparent; border: 0; cursor: pointer; }
.docs__act:hover { color: var(--color-primary); }
.pv { position: fixed; inset: 0; z-index: 60; }
.pv__mask { position: absolute; inset: 0; background: var(--color-mask); }
.pv__panel { position: absolute; top: 0; right: 0; bottom: 0; display: flex; flex-direction: column; gap: 8px; padding: 14px 16px; background: var(--color-bg-elevated); border-left: 1px solid var(--color-border); box-shadow: var(--shadow-pop); }
.pv__handle { z-index: 3; }
.pv__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.pv__title { font-size: var(--font-size-sm); }
.pv__x { padding: 0 6px; font-size: 18px; line-height: 1; color: var(--color-text-tertiary); background: transparent; border: 0; cursor: pointer; }
.pv__tip { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.pv__text { flex: 1 1 auto; margin: 0; padding: 10px 12px; overflow: auto; font-size: 12px; line-height: 1.75; white-space: pre-wrap; word-break: break-word; color: var(--color-text-secondary); background: var(--color-bg); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.pv__md { padding: 4px 2px; font-size: var(--font-size-sm); line-height: 1.8; color: var(--color-text-primary); }
</style>
