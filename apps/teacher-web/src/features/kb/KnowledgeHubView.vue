<!--
  知识库：把原来的「资料库 + 知识库 + 产物 + 专业与课程」合成一个模块，只留这一页。
  一个入口解决四件事：
   - 上传/导入：多格式（md/txt/csv/json/html/docx/xlsx/pptx/pdf/图片/压缩包）都收，原字节落盘；
   - 导出：任意条目按原件下载，不转码；
   - 检索：纯文本与 Office 文档抽取正文后可「加入检索库」，抽不到的（如 PDF）如实说明；
   - agent 产物与专业课程：产物本来就在 artifacts 目录，这里直接按分区可见；课程按专业挂载维护。
-->
<template>
  <div class="kb" :style="{ '--kb-rail-width': railWidth + 'px' }">
    <aside class="kb__rail">
      <p class="kb__railtitle">知识库</p>
      <button v-for="item in SECTIONS" :key="item.key" type="button" class="kb__nav"
        :class="{ 'is-on': section === item.key }" @click="section = item.key">
        <AppIcon :name="item.icon" :size="14" />
        <span class="kb__navlabel">{{ item.label }}</span>
        <span v-if="countOf(item.key) >= 0" class="kb__count">{{ countOf(item.key) }}</span>
      </button>
      <div class="kb__railacts">
        <button type="button" class="kb__btn kb__btn--primary" :disabled="busy" @click="pickFiles">
          <AppIcon name="plus" :size="13" /> 上传资料
        </button>
        <button type="button" class="kb__btn" :disabled="busy" @click="load">刷新</button>
      </div>
      <input ref="fileInput" type="file" multiple class="kb__file" :accept="ACCEPT" @change="onFiles" />
      <p class="kb__railnote">支持 {{ ACCEPT_TEXT }}；同名文件不覆盖，自动加序号。</p>
    </aside>

    <!-- 分区栏把手放在最外层网格上：aside 自己会裁剪溢出内容，放在里面拖不到 -->
    <PaneResizeHandle
      v-model:width="railWidth"
      class="kb__handle"
      storage-key="superedu:kb-rail-width"
      :min="160"
      :max="340"
      :initial="196"
      edge="right"
      placement="manual"
      label="调整知识库分区栏宽度"
    />

    <main class="kb__main">
      <header class="kb__head">
        <div>
          <h1 class="kb__title">{{ title }}</h1>
          <p class="kb__sub">{{ subtitle }}</p>
        </div>
        <p v-if="message" class="kb__msg" :class="{ 'kb__msg--bad': messageBad }">{{ message }}</p>
      </header>

      <div v-if="section === 'curriculum'" class="kb__panel">
        <CurriculumPanel />
      </div>

      <!-- 知识图谱：关联星图 / 主题簇两态，节点静止、光点沿关联流动；点节点右侧出窗口看全文 -->
      <div v-else-if="section === 'graph'" class="kb__graph">
        <KnowledgeGraph class="kb__graphcv" :nodes="graphNodes" :links="graphLinks" :loading="graphLoading" @pick="onGraphPick" @reload="buildGraph" />
      </div>

      <template v-else>
        <div class="kb__tools">
          <input v-model="keyword" class="kb__search" placeholder="搜索文件名或摘要" />
          <span class="kb__hint">{{ filtered.length }} 份{{ keyword ? '（筛选中）' : '' }}</span>
        </div>

        <p v-if="loading" class="kb__state">读取中…</p>
        <p v-else-if="error" class="kb__state kb__state--bad">{{ error }}</p>
        <p v-else-if="!filtered.length" class="kb__state">{{ emptyText }}</p>

        <ul v-else class="kb__list">
          <li v-for="item in filtered" :key="item.id" class="kb__row" :class="{ 'is-on': current?.id === item.id }">
            <button type="button" class="kb__pick" @click="open(item)">
              <span class="kb__ext" :class="'kb__ext--' + toneOf(item)">{{ extLabel(item.name) }}</span>
              <span class="kb__rowtext">
                <span class="kb__name">{{ item.name }}</span>
                <span class="kb__meta">
                  {{ item.dir === 'artifacts' ? 'Agent 产物' : '我上传的' }} · {{ sizeText(item.size) }} · {{ timeText(item.updatedAt) }}
                  <span v-if="indexed.has(item.name)" class="kb__badge">已入检索</span>
                </span>
              </span>
            </button>
            <span class="kb__rowacts">
              <a class="kb__link" :href="exportUrl(item.id)" download>导出</a>
              <button type="button" class="kb__link" :disabled="busy" @click="index(item)">加入检索</button>
            </span>
          </li>
        </ul>
      </template>
    </main>

    <!-- 预览：右侧抽屉窗口，盖在列表上，不把正文挤成一列；内容给全文 -->
    <FilePreviewDrawer :item="current" :busy="busy" @close="current = null" @index="index" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { AppIcon, PaneResizeHandle, usePaneResize } from '@superedu/ui';
import { createKbBase, fetchKbBases, fetchKbDocs, uploadKbDoc } from '@superedu/sdk';
import { fetchLibrary, fetchLibraryText, fileToBase64, libraryExportUrl, uploadLibraryFileBinary, type LibraryItem } from '../../app/api-library.ts';
import CurriculumPanel from './CurriculumPanel.vue';
import { SECTIONS, emptyTextOf, subtitleOf, type SectionKey } from './kb-sections.ts';
import KnowledgeGraph from './graph/KnowledgeGraph.vue';
import FilePreviewDrawer from './FilePreviewDrawer.vue';
import { buildKnowledgeGraph, type GraphLink, type GraphNode } from './graph/graph-data.ts';

const ACCEPT = '.md,.markdown,.txt,.csv,.tsv,.json,.html,.htm,.xml,.yaml,.yml,.docx,.xlsx,.pptx,.pdf,.png,.jpg,.jpeg,.gif,.webp,.zip';
const ACCEPT_TEXT = 'md / txt / csv / json / html / docx / xlsx / pptx / pdf / 图片 / zip';

const items = ref<LibraryItem[]>([]);
const trashItems = ref<LibraryItem[]>([]);
const indexed = ref<Set<string>>(new Set());
const section = ref<SectionKey>('all');
/** 左侧分区栏宽度：可拖拽，记得住 */
const { width: railWidth } = usePaneResize({
  storageKey: 'superedu:kb-rail-width',
  min: 160,
  max: 340,
  initial: 196,
  edge: 'right',
});
const keyword = ref('');
const loading = ref(false);
const busy = ref(false);
const error = ref('');
const message = ref('');
const messageBad = ref(false);
const current = ref<LibraryItem | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
const graphNodes = ref<GraphNode[]>([]);
const graphLinks = ref<GraphLink[]>([]);
const graphLoading = ref(false);

const pool = computed(() => (section.value === 'trash' ? trashItems.value : items.value));
const filtered = computed(() => {
  const q = keyword.value.trim().toLowerCase();
  let list = pool.value;
  if (section.value === 'uploads') list = list.filter((i) => i.dir === 'uploads');
  if (section.value === 'artifacts') list = list.filter((i) => i.dir === 'artifacts');
  if (section.value === 'favorite') list = list.filter((i) => i.favorite);
  if (section.value === 'searchable') list = list.filter((i) => indexed.value.has(i.name));
  if (!q) return list;
  return list.filter((i) => (i.name + ' ' + (i.excerpt ?? '')).toLowerCase().includes(q));
});

const title = computed(() => SECTIONS.find((s) => s.key === section.value)?.label ?? '知识库');
const subtitle = computed(() => subtitleOf(section.value));
const emptyText = computed(() => emptyTextOf(section.value, keyword.value));

function countOf(key: SectionKey): number {
  if (key === 'trash') return trashItems.value.length;
  // 专业与课程、知识图谱是面板不是清单，不显示计数（显示 0 会误导成空）
  if (key === 'curriculum' || key === 'graph') return -1;
  if (key === 'uploads') return items.value.filter((i) => i.dir === 'uploads').length;
  if (key === 'artifacts') return items.value.filter((i) => i.dir === 'artifacts').length;
  if (key === 'favorite') return items.value.filter((i) => i.favorite).length;
  if (key === 'searchable') return indexed.value.size;
  return items.value.length;
}

function extLabel(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase().slice(0, 4) : 'file';
}

function toneOf(item: LibraryItem): string {
  const ext = extLabel(item.name);
  if (['pdf'].includes(ext)) return 'pdf';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) return 'img';
  if (['docx', 'xlsx', 'pptx'].includes(ext)) return 'office';
  return 'text';
}

function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + 'MB';
  if (bytes >= 1024) return Math.round(bytes / 1024) + 'KB';
  return bytes + 'B';
}

function timeText(at: number): string {
  if (!at) return '—';
  const d = new Date(at);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function exportUrl(id: string): string {
  return libraryExportUrl(id);
}

function note(text: string, bad = false): void {
  message.value = text;
  messageBad.value = bad;
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const [all, trash, docs] = await Promise.all([
      fetchLibrary({ scope: 'all' }),
      fetchLibrary({ scope: 'all', section: 'trash' }),
      fetchKbDocs().catch(() => ({ items: [] as Array<{ title: string }> })),
    ]);
    items.value = all.items;
    trashItems.value = trash.items;
    indexed.value = new Set(docs.items.map((d) => d.title));
  } catch (err) {
    error.value = '读取知识库失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    loading.value = false;
  }
}

function pickFiles(): void {
  fileInput.value?.click();
}

async function onFiles(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = '';
  if (!files.length) return;
  busy.value = true;
  let ok = 0;
  const problems: string[] = [];
  for (const file of files) {
    try {
      const base64 = await fileToBase64(file);
      const res = await uploadLibraryFileBinary(file.name, base64);
      ok += 1;
      if (res.extract.status === 'unsupported') problems.push(file.name + '：' + res.extract.note);
    } catch (err) {
      problems.push(file.name + '：' + (err instanceof Error ? err.message : String(err)));
    }
  }
  busy.value = false;
  note(problems.length ? '已保存 ' + ok + ' 个，' + problems.length + ' 个有问题：' + problems.join('；') : '已保存 ' + ok + ' 个文件', problems.length > 0);
  await load();
}

function open(item: LibraryItem): void { current.value = item; }

/** 图谱数据：节点=已入检索的资料 + 每篇的高频关键词；点节点 → 打开那份资料（右侧抽屉） */
async function buildGraph(): Promise<void> {
  graphLoading.value = true;
  try {
    const data = await buildKnowledgeGraph(items.value, indexed.value);
    graphNodes.value = data.nodes;
    graphLinks.value = data.links;
  } finally {
    graphLoading.value = false;
  }
}

function onGraphPick(node: GraphNode): void {
  const hit = items.value.find((item) => item.id === node.refId);
  if (hit) void open(hit);
}

/** 加入检索库：先取正文，取不到就如实拒绝，不写一个空文档进去 */
async function index(item: LibraryItem): Promise<void> {
  busy.value = true;
  try {
    const text = await fetchLibraryText(item.id);
    if (!text.text.trim()) {
      note('「' + item.name + '」没有可检索正文：' + text.note, true);
      return;
    }
    const bases = await fetchKbBases();
    let baseId = bases.items[0]?.id ?? '';
    if (!baseId) {
      const created = await createKbBase({ name: '我的知识库', visibility: 'public' });
      baseId = created.base.id;
    }
    const res = await uploadKbDoc({ baseId, title: item.name, text: text.text });
    indexed.value = new Set([...indexed.value, item.name]);
    note('已加入检索库：切分为 ' + res.chunks + ' 个检索块');
  } catch (err) {
    note('加入检索库失败：' + (err instanceof Error ? err.message : String(err)), true);
  } finally {
    busy.value = false;
  }
}

onMounted(() => { void load(); });
// 切到图谱分区（或资料刚加载完）才去抽正文：不让没看图谱的人白付这一步
watch([section, items], ([value]) => {
  if (value === 'graph' && !graphNodes.value.length && !graphLoading.value) void buildGraph();
});
</script>

<style src="./kb.css"></style>