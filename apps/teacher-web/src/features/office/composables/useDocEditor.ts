/**
 * 编辑器状态：文件清单、当前打开文件、草稿与保存。
 * 只认服务端返回的结构（sheet=二维表 / text=原文 / doc=Markdown 回写），不在前端猜格式。
 */
import { computed, ref } from 'vue';
import {
  fetchDoc, fetchDocs, saveDoc, type DocKind, type DocMeta, type DocView,
} from '../../../app/api-client.ts';

export function useDocEditor() {
  const docs = ref<DocMeta[]>([]);
  const active = ref('');
  const view = ref<DocView | null>(null);
  const loading = ref(false);
  const saving = ref(false);
  const dirty = ref(false);
  const error = ref('');
  const savedAt = ref('');
  const keyword = ref('');

  const kind = computed<DocKind | ''>(() => view.value?.kind ?? '');
  const filtered = computed(() => {
    const term = keyword.value.trim().toLowerCase();
    const list = docs.value.filter((doc) => ['sheet', 'doc', 'text', 'html'].includes(doc.kind));
    if (!term) return list.slice(0, 40);
    return list.filter((doc) => doc.name.toLowerCase().includes(term)).slice(0, 40);
  });

  async function refresh(): Promise<void> {
    try {
      const res = await fetchDocs();
      docs.value = res.items;
    } catch (err) {
      docs.value = [];
      error.value = '读取文件清单失败：' + (err instanceof Error ? err.message : String(err));
    }
  }

  let openSeq = 0;

  async function open(name: string): Promise<void> {
    if (!name) return;
    const seq = ++openSeq;
    loading.value = true;
    error.value = '';
    try {
      const res = await fetchDoc(name);
      if (seq !== openSeq) return;
      view.value = res.item;
      active.value = name;
      dirty.value = false;
      savedAt.value = new Date(res.item.updatedAt).toLocaleTimeString('zh-CN', { hour12: false });
    } catch (err) {
      if (seq !== openSeq) return;
      view.value = null;
      active.value = '';
      const raw = err instanceof Error ? err.message : String(err);
      error.value = /40[34]/.test(raw)
        ? '这份文件不在可编辑清单里（或已被移走）：PDF/PPT 等只读格式请下载后查看，需要改内容可以先导出为 Word / Excel。'
        : '打开失败：' + raw;
    } finally {
      if (seq === openSeq) loading.value = false;
    }
  }

  function setText(text: string): void {
    const base = view.value;
    if (!base) return;
    view.value = { ...base, text };
    dirty.value = true;
  }

  function setCell(row: number, col: number, value: string): void {
    const base = view.value;
    if (!base?.grid) return;
    const next = base.grid.map((line, r) => (r === row ? line.map((cell, c) => (c === col ? value : cell)) : line));
    view.value = { ...base, grid: next };
    dirty.value = true;
  }

  function addRow(): void {
    const base = view.value;
    if (!base?.grid) return;
    const width = Math.max(1, base.grid[0]?.length ?? 1);
    view.value = { ...base, grid: [...base.grid, Array.from({ length: width }, () => '')] };
    dirty.value = true;
  }

  function addColumn(): void {
    const base = view.value;
    if (!base?.grid) return;
    view.value = { ...base, grid: base.grid.map((line) => [...line, '']) };
    dirty.value = true;
  }

  function removeRow(): void {
    const base = view.value;
    if (!base?.grid || base.grid.length <= 1) return;
    view.value = { ...base, grid: base.grid.slice(0, -1) };
    dirty.value = true;
  }

  async function save(): Promise<boolean> {
    const current = view.value;
    if (!current) return false;
    saving.value = true;
    error.value = '';
    try {
      const payload = current.kind === 'sheet'
        ? { name: current.name, grid: current.grid ?? [], sheetName: current.sheetName }
        : { name: current.name, text: current.text ?? '' };
      const res = await saveDoc(payload);
      dirty.value = false;
      savedAt.value = new Date(res.item.updatedAt).toLocaleTimeString('zh-CN', { hour12: false });
      await refresh();
      return true;
    } catch (err) {
      error.value = '保存失败：' + (err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      saving.value = false;
    }
  }

  return {
    docs, active, view, loading, saving, dirty, error, savedAt, keyword, kind, filtered,
    refresh, open, setText, setCell, addRow, addColumn, removeRow, save,
  };
}