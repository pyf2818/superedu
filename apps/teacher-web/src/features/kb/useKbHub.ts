/** 知识库页面状态：加载、筛选、上传/新建/删除/还原、加入检索与图谱数据，视图只负责渲染 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { createKbBase, fetchKbBases, fetchKbDocs, uploadKbDoc } from '@superedu/sdk';
import { fetchLibrary, fetchLibraryText, type LibraryItem } from '../../app/api-library.ts';
import { SECTIONS, emptyTextOf, subtitleOf, type SectionKey } from './kb-sections.ts';
import { buildKnowledgeGraph, type GraphLink, type GraphNode } from './graph/graph-data.ts';
import {
  ACCEPT, ACCEPT_TEXT, createKbFile, purgeKbItem, restoreKbItem, trashKbItem, uploadFiles, uploadSummary,
} from './kb-actions.ts';

/** 顶栏「新建文件」按钮发的广播：知识库页面收到后打开页内新建表单 */
const KB_NEW_EVENT = 'superedu:kb-new';

export function useKbHub() {
  const items = ref<LibraryItem[]>([]);
  const trashItems = ref<LibraryItem[]>([]);
  const indexed = ref<Set<string>>(new Set());
  const section = ref<SectionKey>('all');
  const keyword = ref('');
  const loading = ref(false);
  const busy = ref(false);
  const error = ref('');
  const message = ref('');
  const messageBad = ref(false);
  const current = ref<LibraryItem | null>(null);
  const creating = ref(false);
  const newName = ref('');
  const createInput = ref<HTMLInputElement | null>(null);
  const fileInput = ref<HTMLInputElement | null>(null);
  const folderInput = ref<HTMLInputElement | null>(null);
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

  function note(text: string, bad = false): void {
    message.value = text;
    messageBad.value = bad;
  }

  async function load(): Promise<void> {
    loading.value = true;
    error.value = '';
    try {
      // 知识库看的是整库而不是「最近 40 条」：显式要上限 500，文件夹上传后才不会被悄悄截断
      const [all, trash, docs] = await Promise.all([
        fetchLibrary({ scope: 'all', limit: 500 }),
        fetchLibrary({ scope: 'all', section: 'trash', limit: 500 }),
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

  function pickFiles(): void { fileInput.value?.click(); }
  function pickFolder(): void { folderInput.value?.click(); }

  /** 单个文件与整文件夹共用一条上传路径：input 里拿到的 File 列表逐个二进制直传 */
  async function onFiles(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const picked = Array.from(input.files ?? []);
    input.value = '';
    if (!picked.length) return;
    busy.value = true;
    try {
      const outcome = await uploadFiles(picked, (text) => note(text));
      const summary = uploadSummary(outcome);
      note(summary.text, summary.bad);
      await load();
    } finally {
      busy.value = false;
    }
  }

  function openCreate(): void {
    if (section.value === 'curriculum' || section.value === 'graph') section.value = 'all';
    creating.value = true;
    void nextTick(() => createInput.value?.focus());
  }

  function cancelCreate(): void {
    creating.value = false;
    newName.value = '';
  }

  async function submitCreate(): Promise<void> {
    if (!newName.value.trim()) return;
    busy.value = true;
    try {
      const item = await createKbFile(newName.value);
      creating.value = false;
      newName.value = '';
      await load();
      current.value = item;
      note('已新建：' + item.name);
    } catch (err) {
      note('新建失败：' + (err instanceof Error ? err.message : String(err)), true);
    } finally {
      busy.value = false;
    }
  }

  function open(item: LibraryItem): void { current.value = item; }

  /** 单条写动作统一收口：忙碌态、关闭已删条目的预览、失败如实提示、成功后刷新 */
  async function act(label: string, item: LibraryItem, run: () => Promise<void>): Promise<void> {
    busy.value = true;
    try {
      await run();
      if (current.value?.id === item.id) current.value = null;
      await load();
      note(label + '：' + item.name);
    } catch (err) {
      note(label + '失败：' + (err instanceof Error ? err.message : String(err)), true);
    } finally {
      busy.value = false;
    }
  }

  function remove(item: LibraryItem): void {
    if (window.confirm('把「' + item.name + '」移入回收站？')) void act('已移入回收站', item, () => trashKbItem(item));
  }

  function restore(item: LibraryItem): void {
    void act('已还原', item, () => restoreKbItem(item));
  }

  function purge(item: LibraryItem): void {
    if (window.confirm('彻底删除「' + item.name + '」？这一步不可恢复。')) void act('已彻底删除', item, () => purgeKbItem(item));
  }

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

  function onKbNew(): void { openCreate(); }

  onMounted(() => {
    window.addEventListener(KB_NEW_EVENT, onKbNew);
    void load();
  });
  onBeforeUnmount(() => { window.removeEventListener(KB_NEW_EVENT, onKbNew); });
  // 切到图谱分区（或资料刚加载完）才去抽正文：不让没看图谱的人白付这一步
  watch([section, items], ([value]) => {
    if (value === 'graph' && !graphNodes.value.length && !graphLoading.value) void buildGraph();
  });

  return {
    indexed, section, keyword, loading, busy, error, message, messageBad, current, creating, newName,
    createInput, fileInput, folderInput, graphNodes, graphLinks, graphLoading, filtered, title, subtitle, emptyText,
    ACCEPT, ACCEPT_TEXT, countOf, note, load, pickFiles, pickFolder, onFiles, openCreate, cancelCreate,
    submitCreate, open, remove, restore, purge, buildGraph, onGraphPick, index,
  };
}
