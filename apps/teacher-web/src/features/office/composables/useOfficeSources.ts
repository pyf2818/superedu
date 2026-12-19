/**
 * 办公输入框的「数据与资料」：源表（工作区表格）、知识库（检索范围）、资料（知识库文件与资料库文件夹）。
 * 三样都真的进任务：源表走 attachments，知识库走 kbBaseIds，资料正文随任务提交。
 */
import { computed, ref } from 'vue';
import { fetchKbBases, fetchKbDoc, fetchKbDocs, type KbBase, type KbDocSummary, type TaskMaterial } from '@superedu/sdk';
import { fetchInputFiles, type InputFile } from '../../../app/api-client.ts';
import { fetchLibrary, fetchLibraryText, type LibraryItem } from '../../../app/api-library.ts';

/** 一次最多带几份资料、每份最多带多少字：正文进模型上下文，必须有天花板 */
const MATERIAL_MAX = 6;
const MATERIAL_CHARS = 8000;

export interface SourceGroup {
  /** 文件夹名（资料库分组）；空分组归到「未分组」 */
  name: string;
  items: LibraryItem[];
}

export function useOfficeSources() {
  const files = ref<InputFile[]>([]);
  const bases = ref<KbBase[]>([]);
  const kbDocs = ref<KbDocSummary[]>([]);
  const library = ref<LibraryItem[]>([]);
  /** 选中的源表文件名（工作区表格，单选） */
  const table = ref('');
  /** 选中的知识库（检索范围，多选） */
  const baseIds = ref<string[]>([]);
  /** 选中的资料：'kb:<docId>' 或 'lib:<itemId>' */
  const materialIds = ref<string[]>([]);
  const keyword = ref('');
  const loading = ref(false);
  const note = ref('');

  /** 资料库按分组（=文件夹）归类 */
  const groups = computed<SourceGroup[]>(() => {
    const map = new Map<string, LibraryItem[]>();
    for (const item of library.value) {
      if (item.dir === 'trash') continue;
      const key = item.group || '未分组';
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return [...map.entries()].map(([name, items]) => ({ name, items }));
  });

  /** 关键词过滤：源表、知识库、资料共用一个搜索框 */
  const hit = (text: string): boolean => {
    const q = keyword.value.trim().toLowerCase();
    return !q || text.toLowerCase().includes(q);
  };
  const shownFiles = computed(() => files.value.filter((f) => hit(f.name)));
  const shownBases = computed(() => bases.value.filter((b) => hit(b.name)));
  const shownDocs = computed(() => kbDocs.value.filter((d) => hit(d.title)));
  const shownGroups = computed(() => groups.value
    .map((group) => ({ ...group, items: group.items.filter((item) => hit(item.name)) }))
    .filter((group) => group.items.length));

  async function refresh(): Promise<void> {
    loading.value = true;
    try {
      const [inputFiles, baseList, docList, lib] = await Promise.all([
        fetchInputFiles().catch(() => ({ items: [] as InputFile[] })),
        fetchKbBases().catch(() => ({ items: [] as KbBase[] })),
        fetchKbDocs().catch(() => ({ items: [] as KbDocSummary[] })),
        fetchLibrary({ scope: 'all', limit: 200 }).catch(() => ({ items: [] as LibraryItem[] })),
      ]);
      files.value = inputFiles.items;
      bases.value = baseList.items;
      kbDocs.value = docList.items;
      library.value = lib.items;
      if (!table.value && files.value[0]) table.value = files.value[0].name;
    } catch (err) {
      note.value = '读取资料失败：' + (err instanceof Error ? err.message : String(err));
    } finally {
      loading.value = false;
    }
  }

  function toggleBase(id: string): void {
    baseIds.value = baseIds.value.includes(id)
      ? baseIds.value.filter((item) => item !== id)
      : [...baseIds.value, id];
  }

  function toggleMaterial(id: string): void {
    materialIds.value = materialIds.value.includes(id)
      ? materialIds.value.filter((item) => item !== id)
      : [...materialIds.value, id];
  }

  /** 整组选取：文件夹里的文件一次勾上；已全选就整组取消 */
  function toggleGroup(items: LibraryItem[]): void {
    const ids = items.map((item) => 'lib:' + item.id);
    const allOn = ids.every((id) => materialIds.value.includes(id));
    materialIds.value = allOn
      ? materialIds.value.filter((id) => !ids.includes(id))
      : [...new Set([...materialIds.value, ...ids])];
  }

  /** 提交前把选中的资料换成正文：模型要读到的是内容，不是文件名 */
  async function buildMaterials(): Promise<TaskMaterial[]> {
    const picked = materialIds.value.slice(0, MATERIAL_MAX);
    const out: TaskMaterial[] = [];
    const skipped: string[] = [];
    for (const id of picked) {
      try {
        if (id.startsWith('kb:')) {
          const res = await fetchKbDoc(id.slice(3));
          const text = res.doc?.text ?? '';
          if (!text.trim()) { skipped.push(res.doc?.title ?? id); continue; }
          out.push({ name: res.doc.title, text: text.slice(0, MATERIAL_CHARS) });
        } else {
          const res = await fetchLibraryText(id.slice(4));
          if (!res.text.trim()) { skipped.push(res.name); continue; }
          out.push({ name: res.name, text: res.text.slice(0, MATERIAL_CHARS) });
        }
      } catch {
        skipped.push(id);
      }
    }
    const extra = materialIds.value.length - picked.length;
    if (extra > 0) skipped.push('另有 ' + extra + ' 份未带（一次最多 ' + MATERIAL_MAX + ' 份）');
    note.value = skipped.length ? '这几份没带进去：' + skipped.join('、') : '';
    return out;
  }

  /** 输入框上的那枚胶囊：说清现在带着什么 */
  function summary(): string {
    const parts: string[] = [];
    if (table.value) parts.push('源表 ' + table.value);
    if (baseIds.value.length) parts.push('知识库 ' + baseIds.value.length);
    if (materialIds.value.length) parts.push('资料 ' + materialIds.value.length);
    return parts.length ? parts.join(' · ') : '选数据与资料';
  }

  return {
    files, bases, kbDocs, groups, table, baseIds, materialIds, keyword, loading, note,
    shownFiles, shownBases, shownDocs, shownGroups,
    refresh, toggleBase, toggleMaterial, toggleGroup, buildMaterials, summary,
  };
}
