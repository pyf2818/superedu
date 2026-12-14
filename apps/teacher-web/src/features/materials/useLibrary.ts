/** 资料库的状态与动作：页面只负责画，取数与写操作都在这里，避免视图里散落 fetch */
import { computed, ref } from 'vue';
import {
  createLibraryDoc, createLibraryShare, fetchLibrary, fetchLibraryShares, libraryGroups, markLibraryOpened,
  purgeLibraryItem, restoreLibraryItem, revokeLibraryShare, setLibraryFavorite, setLibraryGroup,
  trashLibraryItem, uploadLibraryFile,
  type LibraryItem, type LibraryScope, type LibrarySection, type LibraryShare, type LibraryView,
} from '../../app/api-client.ts';

export type { LibraryItem, LibrarySection, LibraryScope, LibraryShare };

export function useLibrary() {
  const section = ref<LibrarySection>('recent');
  const group = ref('');
  const scope = ref<LibraryScope>('all');
  const keyword = ref('');
  const type = ref('');
  const mode = ref<'list' | 'grid'>('list');
  const view = ref<LibraryView | null>(null);
  const shares = ref<LibraryShare[]>([]);
  const loading = ref(false);
  const busy = ref(false);
  const error = ref('');
  const message = ref('');

  const items = computed(() => view.value?.items ?? []);
  const counts = computed(() => view.value?.counts ?? { all: 0, artifacts: 0, docs: 0, uploads: 0, favorite: 0, links: 0, trash: 0 });
  const groups = computed(() => view.value?.groups ?? []);

  let timer: ReturnType<typeof setTimeout> | undefined;

  async function load(): Promise<void> {
    loading.value = true;
    error.value = '';
    try {
      view.value = await fetchLibrary({
        section: section.value, group: group.value, scope: scope.value,
        q: keyword.value.trim(), type: type.value,
      });
    } catch (err) {
      error.value = '读取资料库失败：' + (err instanceof Error ? err.message : String(err));
    } finally {
      loading.value = false;
    }
  }

  function search(text: string): void {
    keyword.value = text;
    if (timer) clearTimeout(timer);
    // 输入即搜：300ms 内不再敲就发一次，别每个字符都打后端
    timer = setTimeout(() => { void load(); }, 300);
  }

  async function go(next: Partial<{ section: LibrarySection; group: string; scope: LibraryScope }>): Promise<void> {
    if (next.section) section.value = next.section;
    if (next.group !== undefined) group.value = next.group;
    if (next.scope) scope.value = next.scope;
    await load();
  }

  async function run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    busy.value = true;
    try {
      const out = await fn();
      message.value = label;
      await load();
      return out;
    } catch (err) {
      message.value = label + '失败：' + (err instanceof Error ? err.message : String(err));
      return undefined;
    } finally {
      busy.value = false;
    }
  }

  const create = (kind: 'doc' | 'sheet', name: string) => run('已新建 ' + name, () => createLibraryDoc(kind, name));

  async function upload(file: File): Promise<void> {
    if (file.size > 2 * 1024 * 1024) {
      message.value = '文件超过 2MB：文本类资料请先精简，二进制暂不支持直接入库';
      return;
    }
    const text = await file.text();
    const out = await run('已上传 ' + file.name, () => uploadLibraryFile(file.name, text));
    if (out && out.overwritten) message.value = '已覆盖同名文件：' + file.name;
  }

  const favorite = (item: LibraryItem) => run(item.favorite ? '已取消收藏' : '已收藏', () => setLibraryFavorite(item.id, !item.favorite));
  const assignGroup = (item: LibraryItem, name: string) => run(name ? '已归入「' + name + '」' : '已移出分组', () => setLibraryGroup(item.id, name));
  const createGroup = (name: string) => run('已新建分组「' + name + '」', () => libraryGroups('create', name));
  const deleteGroup = (name: string) => run('已删除分组「' + name + '」', () => libraryGroups('delete', name));
  const trash = (item: LibraryItem) => run('已移入回收站：' + item.name, () => trashLibraryItem(item.id));
  const restore = (item: LibraryItem) => run('已还原：' + item.name, () => restoreLibraryItem(item.id));
  const purge = (item: LibraryItem) => run('已彻底删除：' + item.name, () => purgeLibraryItem(item.id));

  async function open(item: LibraryItem): Promise<void> {
    void markLibraryOpened(item.id).catch(() => undefined);
  }

  async function loadShares(id?: string): Promise<void> {
    try {
      shares.value = (await fetchLibraryShares(id)).items;
    } catch {
      shares.value = [];
    }
  }

  /** 分享天数 0 表示长期有效；复制失败不假装成功，把链接显示出来让人手动复制 */
  async function share(item: LibraryItem, days = 0): Promise<void> {
    busy.value = true;
    try {
      const out = await createLibraryShare(item.id, days);
      const abs = new URL(out.url, window.location.origin).toString();
      try {
        await navigator.clipboard.writeText(abs);
        message.value = '已生成只读链接并复制：' + item.name;
      } catch {
        message.value = '已生成只读链接（复制失败，请手动复制）：' + abs;
      }
      await load();
    } catch (err) {
      message.value = '生成链接失败：' + (err instanceof Error ? err.message : String(err));
    } finally {
      busy.value = false;
    }
  }

  const revoke = (token: string) => run('已撤销链接', () => revokeLibraryShare(token));

  function clearTimer(): void {
    if (timer) clearTimeout(timer);
  }

  return {
    section, group, scope, keyword, type, mode, view, items, counts, groups, shares,
    loading, busy, error, message,
    load, search, go, create, upload, favorite, assignGroup, createGroup, deleteGroup,
    trash, restore, purge, open, loadShares, share, revoke, clearTimer,
  };
}