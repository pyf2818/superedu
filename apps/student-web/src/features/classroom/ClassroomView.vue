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
                  <span class="doc__title">{{ doc.title }}</span>
                  <span class="doc__meta">{{ doc.size }} 字</span>
                  <AppButton size="sm" variant="ghost" @click="askDoc(base, doc)">进入助学</AppButton>
                </div>
              </div>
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
import { useRouter } from 'vue-router';
import { AppButton, AppCard, AppPage } from '@superedu/ui';
import { fetchKbBases, fetchKbDocs, type KbBase, type KbDocSummary } from '@superedu/sdk';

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
