<!-- 我的课堂：按课程聚合教师公开的知识库与文档；未公开的库不会出现在这里 -->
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
              <div v-if="base.expanded" class="docs">
                <div v-for="doc in base.docs" :key="doc.id" class="doc">
                  <button type="button" class="doc__open" title="打开查看完整内容" @click="openDoc(doc)">
                    <span class="doc__title">{{ doc.title }}</span>
                    <span class="doc__meta">{{ doc.size }} 字 · 点击查看</span>
                  </button>
                  <AppButton size="sm" variant="ghost" @click="askDoc(base, doc)">进入助学</AppButton>
                </div>
              </div>
            </li>
          </ul>
        </li>
      </ul>
      <p v-if="!groups.length" class="hint">老师还没有公开课程资料。可以先到「助学对话」用你自己的资料提问。</p>
    </AppCard>

    <!-- 右侧抽屉：打开看老师发布资料的完整内容（老师更新后这里读到的也是最新版） -->
    <div v-if="preview" class="pd" role="dialog" aria-label="资料预览">
      <div class="pd__mask" @click="preview = null" />
      <aside class="pd__panel" :style="{ width: 'min(' + panelPx + 'px, 94vw)' }">
        <PaneResizeHandle
          v-model:width="panelPx"
          class="pd__handle"
          storage-key="superedu:classroom-preview-width"
          :min="360"
          :max="860"
          :initial="560"
          edge="left"
          label="调整资料预览宽度"
        />
        <header class="pd__head">
          <strong class="pd__title">{{ preview.title }}</strong>
          <button type="button" class="pd__x" title="关闭" @click="preview = null">×</button>
        </header>
        <p v-if="previewLoading" class="hint">正在读取全文…</p>
        <p v-else-if="previewNote" class="hint">{{ previewNote }}</p>
        <pre v-else class="pd__text">{{ preview.text }}</pre>
      </aside>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { AppButton, AppCard, AppPage, PaneResizeHandle } from '@superedu/ui';
import { fetchKbBases, fetchKbDoc, fetchKbDocs, type KbBase, type KbDocSummary } from '@superedu/sdk';

const preview = ref<{ title: string; text: string } | null>(null);
const panelPx = ref(560);
const previewLoading = ref(false);
const previewNote = ref('');

/** 打开资料看全文：后端按可见性过滤，拿不到就是真拿不到 */
async function openDoc(doc: KbDocSummary): Promise<void> {
  preview.value = { title: doc.title, text: '' };
  previewNote.value = '';
  previewLoading.value = true;
  try {
    const res = await fetchKbDoc(doc.id);
    if (preview.value?.title !== doc.title) return;
    preview.value = { title: res.doc.title, text: res.doc.text || '' };
    if (!res.doc.text) previewNote.value = '这份文档没有可显示的文本内容。';
  } catch (err) {
    previewNote.value = '读取失败：' + (err as Error).message;
  } finally {
    previewLoading.value = false;
  }
}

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
    const data = await fetchKbBases();
    bases.value = data.items;
    // 加载时就取回每个可见库的文档清单：列表上的「N 份文档」必须是真实数字，不能等展开才算
    const pairs = await Promise.all(data.items.map(async (base) => {
      const res = await fetchKbDocs(base.id);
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

const router = useRouter();
function askDoc(base: KbBase, doc: KbDocSummary): void {
  void router.push({
    path: '/',
    query: { prompt: '请结合老师公开资料《' + base.name + ' / ' + doc.title + '》为我讲解核心概念，并出一个交互演示或自测题' },
  });
}

function toggle(baseId: string): void {
  open.value = { ...open.value, [baseId]: !open.value[baseId] };
}

// 切回这个页面就重新拉一次：老师刚发布或更新的资料不用等手动刷新
function onFocus(): void { if (!preview.value) void load(); }
onMounted(() => { void load(); window.addEventListener('focus', onFocus); });
onBeforeUnmount(() => { window.removeEventListener('focus', onFocus); });
</script>

<style scoped>
.row { display: flex; gap: var(--space-2); align-items: center; margin-bottom: var(--space-3); }
.field { flex: 1; padding: var(--space-2); font-size: var(--font-size-sm); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); }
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
.doc__open { display: flex; gap: var(--space-2); align-items: baseline; padding: 2px 6px; font: inherit; color: inherit; text-align: left; background: transparent; border: 0; border-radius: var(--radius-sm); cursor: pointer; }
.doc__open:hover { background: var(--color-surface-hover); }
.doc__title { font-size: var(--font-size-xs); }
.pd { position: fixed; inset: 0; z-index: 60; }
.pd__mask { position: absolute; inset: 0; background: var(--color-mask); }
.pd__panel { position: absolute; top: 0; right: 0; bottom: 0; display: flex; flex-direction: column; gap: 8px; padding: 14px 16px; background: var(--color-bg-elevated); border-left: 1px solid var(--color-border); box-shadow: var(--shadow-pop); }
.pd__handle { z-index: 3; }
.pd__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.pd__title { font-size: var(--font-size-sm); }
.pd__x { padding: 0 6px; font-size: 18px; line-height: 1; color: var(--color-text-tertiary); background: transparent; border: 0; cursor: pointer; }
.pd__text { flex: 1 1 auto; margin: 0; padding: 10px 12px; overflow: auto; font-size: 12px; line-height: 1.75; white-space: pre-wrap; word-break: break-word; color: var(--color-text-secondary); background: var(--color-bg); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.doc__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); margin-bottom: var(--space-2); }
</style>
