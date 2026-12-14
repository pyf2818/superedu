<!-- 资料库：左栏分区（最近/收藏/产物/文档/对外链接/分组/回收站）+ 右栏搜索筛选与新建入口 -->
<template>
  <div class="lib">
    <LibrarySidebar
      :section="lib.section.value" :group="lib.group.value" :scope="lib.scope.value"
      :counts="lib.counts.value" :groups="lib.groups.value"
      @section="pick" @group="pickGroup" @scope="pickScope"
      @create-group="newGroup" @delete-group="dropGroup"
    />

    <main class="main">
      <header class="head">
        <div class="head__text">
          <h1 class="head__title">{{ meta.title }}</h1>
          <p class="head__sub">{{ meta.sub }} · 共 {{ lib.items.value.length }} 份{{ lib.view.value?.truncated ? '（只列前 ' + lib.items.value.length + ' 条，搜索或筛选可继续缩小）' : '' }}</p>
        </div>
        <p v-if="lib.message.value" class="head__msg">{{ lib.message.value }}</p>
      </header>

      <template v-if="lib.section.value !== 'trash'">
        <LibraryToolbar
          :keyword="lib.keyword.value" :type="lib.type.value" :mode="lib.mode.value"
          @search="lib.search" @type="onType" @mode="lib.mode.value = $event" />
        <LibraryQuickCards
          :busy="lib.busy.value"
          @create-doc="createDoc" @create-sheet="createSheet" @upload="onUpload" />
      </template>

      <div v-if="lib.section.value === 'links' && lib.shares.value.length" class="shares">
        <p class="shares__title">链接状态</p>
        <ul class="shares__list">
          <li v-for="s in lib.shares.value" :key="s.token" class="shares__item">
            <span class="shares__name">{{ s.name }}</span>
            <span class="shares__meta">{{ s.active ? '有效' : '已撤销' }} · {{ shareTime(s.expiresAt) }}</span>
            <button v-if="s.active" type="button" class="shares__revoke" @click="lib.revoke(s.token)">撤销</button>
          </li>
        </ul>
      </div>

      <section class="list">
        <p v-if="lib.loading.value" class="hint">读取中…</p>
        <p v-else-if="lib.error.value" class="hint hint--bad">{{ lib.error.value }}</p>
        <div v-else-if="!lib.items.value.length" class="empty">
          <p class="empty__title">{{ emptyTitle }}</p>
          <p class="empty__sub">{{ emptySub }}</p>
        </div>
        <LibraryRows
          v-else
          :items="lib.items.value" :mode="lib.mode.value" :section="lib.section.value" :groups="lib.groups.value"
          @open="preview" @favorite="lib.favorite" @group="lib.assignGroup"
          @share="lib.share" @trash="moveTrash" @restore="lib.restore" @purge="dropForever" />
      </section>
    </main>

    <LibraryPreview :item="current" @close="current = null" @edit="edit" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useLibrary, type LibraryItem, type LibraryScope, type LibrarySection } from './useLibrary.ts';
import LibrarySidebar from './components/LibrarySidebar.vue';
import LibraryToolbar from './components/LibraryToolbar.vue';
import LibraryQuickCards from './components/LibraryQuickCards.vue';
import LibraryRows from './components/LibraryRows.vue';
import LibraryPreview from './components/LibraryPreview.vue';

const lib = useLibrary();
const router = useRouter();
const current = ref<LibraryItem | null>(null);

const TITLES: Record<LibrarySection, { title: string; sub: string }> = {
  recent: { title: '最近', sub: '最近打开与改动过的资料' },
  favorite: { title: '收藏', sub: '你标了星的资料' },
  artifacts: { title: '产物', sub: 'Agent 生成并留在工作区的文件' },
  docs: { title: '文档', sub: '可编辑的文档与表格' },
  uploads: { title: '上传', sub: '从本机上传的资料' },
  links: { title: '对外链接', sub: '已经生成只读链接的资料' },
  trash: { title: '回收站', sub: '删除的资料可还原，彻底删除不可恢复' },
  group: { title: '分组', sub: '按分组收拢的资料' },
};

const meta = computed(() => {
  const base = TITLES[lib.section.value];
  const scopeText = lib.scope.value === 'mine' ? '我创建的' : lib.scope.value === 'joined' ? '我参与的' : '全部';
  if (lib.section.value === 'group') return { title: '分组：' + (lib.group.value || '未命名'), sub: scopeText + ' · ' + base.sub };
  return { title: base.title, sub: base.sub + ' · ' + scopeText };
});

const emptyTitle = computed(() => (lib.keyword.value ? '没有匹配「' + lib.keyword.value + '」的资料' : '这里还是空的'));
const emptySub = computed(() => {
  if (lib.keyword.value) return '换个关键词，或把类型筛选切回全部试试。';
  if (lib.section.value === 'trash') return '回收站里的资料可以随时还原，清理干净后才会真正消失。';
  if (lib.scope.value === 'joined') return '这里放别人创建、以及早期没有登记归属的文件；新建或上传的资料会出现在「我创建的」里。';
  return '用上方的新建或上传，先把第一份资料放进来。';
});

async function afterChange(): Promise<void> {
  if (lib.section.value === 'links') await lib.loadShares();
}

async function pick(section: LibrarySection): Promise<void> {
  await lib.go({ section, group: '' });
  await afterChange();
}

const pickGroup = (name: string) => void lib.go({ section: 'group', group: name });
const pickScope = (scope: LibraryScope) => void lib.go({ scope });

function newGroup(): void {
  const name = window.prompt('新建分组名称（例如：技能大赛、期中复习）')?.trim();
  if (name) void lib.createGroup(name);
}

function dropGroup(name: string): void {
  if (window.confirm('删除分组「' + name + '」？分组里的文件不会被删除。')) void lib.deleteGroup(name);
}

const createDoc = (name: string) => void lib.create('doc', name).then(afterChange);
const createSheet = (name: string) => void lib.create('sheet', name).then(afterChange);
const onUpload = (file: File) => void lib.upload(file).then(afterChange);
const onType = (type: string) => { lib.type.value = type; void lib.load(); };

async function preview(item: LibraryItem): Promise<void> {
  await lib.open(item);
  current.value = item;
}

function edit(item: LibraryItem): void {
  current.value = null;
  void router.push({ path: '/office', query: { doc: item.name } });
}

function moveTrash(item: LibraryItem): void {
  if (window.confirm('把「' + item.name + '」移入回收站？')) void lib.trash(item);
}

function dropForever(item: LibraryItem): void {
  if (window.confirm('彻底删除「' + item.name + '」？这一步不可恢复。')) void lib.purge(item);
}

function shareTime(expiresAt: number): string {
  if (!expiresAt) return '长期有效';
  const d = new Date(expiresAt);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + ' 到期';
}

onMounted(async () => {
  await lib.load();
  await afterChange();
});
onBeforeUnmount(() => lib.clearTimer());
</script>

<style scoped>
.lib { display: flex; min-height: 0; height: 100%; }
.main { display: flex; flex-direction: column; gap: var(--space-3); flex: 1; min-width: 0; padding: var(--space-4); overflow: auto; }
.head { display: flex; align-items: flex-end; justify-content: space-between; gap: var(--space-3); flex-wrap: wrap; }
.head__title { margin: 0; font-size: var(--font-size-lg, 20px); font-weight: var(--font-weight-semibold); }
.head__sub { margin: 2px 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.head__msg { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.shares { display: grid; gap: 4px; padding: var(--space-2); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.shares__title { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.shares__list { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
.shares__item { display: flex; align-items: center; gap: var(--space-2); font-size: var(--font-size-xs); }
.shares__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.shares__meta { color: var(--color-text-tertiary); }
.shares__revoke { padding: 2px 6px; font-size: var(--font-size-xs); color: #c62828; background: transparent; border: 1px solid currentColor; border-radius: 4px; cursor: pointer; }
.list { flex: 1; min-height: 0; }
.hint { margin: 0; font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.hint--bad { color: #c62828; }
.empty { display: grid; gap: 4px; padding: 32px var(--space-4); text-align: center; border: 1px dashed var(--color-border); border-radius: var(--radius-sm); }
.empty__title { margin: 0; font-size: var(--font-size-sm); }
.empty__sub { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
@media (max-width: 900px) {
  .lib { flex-direction: column; height: auto; }
  .main { padding: var(--space-3); }
}
</style>