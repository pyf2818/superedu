/** 资料库动作：新建、上传、收藏、分组、回收站、最近打开。每个动作都先校验文件确实存在，不做静默成功 */
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { libraryDir, mutateIndex, moveToTrash, readIndex, restoreFromTrash } from './store.ts';
import {
  absOf, idOf, kindOf, MAX_UPLOAD, NAME_RE, parseId, readAll, trashNameOf, uniqueName,
  type LibraryDir, type LibraryItem,
} from './items.ts';

export interface Owner { id: string; name: string }

function findItem(root: string, id: string): LibraryItem | undefined {
  return readAll(root).find((i) => i.id === id);
}

/** 新建文档（Markdown/文本）或表格（CSV/TSV）：给一份能直接下笔的骨架 */
export function createLibraryItem(root: string, kind: 'doc' | 'sheet', rawName: string, owner: Owner): { error: string } | { item: LibraryItem } {
  const name = basename(String(rawName ?? '').trim());
  if (!name) return { error: '需要文件名' };
  const ext = extname(name).toLowerCase();
  if (kind === 'doc' ? !['.md', '.markdown', '.txt'].includes(ext) : !['.csv', '.tsv'].includes(ext)) {
    return { error: kind === 'doc' ? '文档请用 .md / .txt 结尾' : '表格请用 .csv / .tsv 结尾' };
  }
  if (!NAME_RE.test(name)) return { error: '文件名只允许中英文、数字、空格、点、短横线与括号' };
  const dir: LibraryDir = 'artifacts';
  const finalName = uniqueName(root, dir, name);
  mkdirSync(join(root, dir), { recursive: true });
  const title = finalName.replace(/\.[^.]+$/, '');
  const skeleton = kind === 'doc'
    ? ['# ' + title, '', '## 背景', '', '## 要点', '', '- ', ''].join('\n')
    : '序号,事项,负责人,截止时间\n1,,\n';
  writeFileSync(absOf(root, dir, finalName), skeleton, 'utf8');
  const at = Date.now();
  mutateIndex(root, (index) => {
    const key = idOf(dir, finalName);
    index.items[key] = { ...(index.items[key] ?? {}), ownerId: owner.id, ownerName: owner.name, createdAt: at, openedAt: at };
  });
  const item = findItem(root, idOf(dir, finalName));
  return item ? { item } : { error: '新建后未能读回，请刷新重试' };
}

export function uploadLibraryFile(root: string, rawName: string, text: string, owner: Owner): { error: string; code?: string } | { item: LibraryItem; overwritten: boolean } {
  const raw = String(rawName ?? '').trim();
  const name = basename(raw);
  // 目录跳转必须明确拒绝：静默改名会让人以为传到了别的位置
  if (raw !== name || /[\\/:]/.test(raw)) return { error: '文件名不允许包含路径分隔符或目录跳转', code: 'bad_name' };
  if (!name || !NAME_RE.test(name)) return { error: '文件名只允许中英文、数字、空格、点、短横线与括号，后缀限 md/txt/csv/tsv/json/html', code: 'bad_name' };
  if (!String(text ?? '').trim()) return { error: '文件内容为空', code: 'empty_content' };
  if (Buffer.byteLength(text, 'utf8') > MAX_UPLOAD) return { error: '单文件上限 2MB；更大的文件请先在本地拆分', code: 'too_large' };
  const dir: LibraryDir = 'uploads';
  const abs = absOf(root, dir, name);
  const overwritten = existsSync(abs);
  mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(abs, text.replace(/\r?\n/g, '\n'), 'utf8');
  const at = Date.now();
  mutateIndex(root, (index) => {
    const key = idOf(dir, name);
    index.items[key] = { ...(index.items[key] ?? {}), ownerId: owner.id, ownerName: owner.name, createdAt: index.items[key]?.createdAt ?? at, openedAt: at };
  });
  const item = findItem(root, idOf(dir, name));
  return item ? { item, overwritten } : { error: '上传后未能读回，请刷新重试' };
}

export function setFavorite(root: string, id: string, favorite: boolean): boolean {
  const parsed = parseId(id);
  if (!parsed || parsed.dir === 'trash') return false;
  if (!existsSync(absOf(root, parsed.dir, parsed.name))) return false;
  mutateIndex(root, (index) => {
    index.items[id] = { ...(index.items[id] ?? {}), favorite };
  });
  return true;
}

export function setGroup(root: string, id: string, group: string): boolean {
  const parsed = parseId(id);
  if (!parsed || parsed.dir === 'trash') return false;
  if (!existsSync(absOf(root, parsed.dir, parsed.name))) return false;
  mutateIndex(root, (index) => {
    const name = group.trim().slice(0, 40);
    index.items[id] = { ...(index.items[id] ?? {}), group: name };
    if (name && !index.groups.includes(name)) index.groups.push(name);
  });
  return true;
}

export function createGroup(root: string, rawName: string): { error: string } | { name: string } {
  const name = String(rawName ?? '').trim().slice(0, 40);
  if (!name) return { error: '分组名不能为空' };
  mutateIndex(root, (index) => {
    if (!index.groups.includes(name)) index.groups.push(name);
  });
  return { name };
}

export function renameGroup(root: string, from: string, to: string): boolean {
  const next = String(to ?? '').trim().slice(0, 40);
  if (!from || !next) return false;
  mutateIndex(root, (index) => {
    index.groups = index.groups.map((g) => (g === from ? next : g));
    for (const [id, meta] of Object.entries(index.items)) {
      if (meta.group === from) index.items[id] = { ...meta, group: next };
    }
  });
  return true;
}

export function deleteGroup(root: string, name: string): void {
  mutateIndex(root, (index) => {
    index.groups = index.groups.filter((g) => g !== name);
    for (const [id, meta] of Object.entries(index.items)) {
      if (meta.group === name) index.items[id] = { ...meta, group: '' };
    }
  });
}

export function trashItem(root: string, id: string): boolean {
  const parsed = parseId(id);
  if (!parsed || parsed.dir === 'trash') return false;
  const abs = absOf(root, parsed.dir, parsed.name);
  if (!existsSync(abs) || !statSync(abs).isFile()) return false;
  const rel = moveToTrash(root, trashNameOf(parsed.dir, parsed.name), abs);
  mutateIndex(root, (index) => {
    index.items[id] = { ...(index.items[id] ?? {}), trashedAt: Date.now(), trashPath: rel };
  });
  return true;
}

export function restoreItem(root: string, id: string): boolean {
  const parsed = parseId(id);
  if (!parsed || parsed.dir === 'trash') return false;
  const meta = readIndex(root).items[id];
  if (!meta?.trashPath) return false;
  const abs = absOf(root, parsed.dir, parsed.name);
  try {
    restoreFromTrash(root, meta.trashPath, abs);
  } catch {
    return false;
  }
  mutateIndex(root, (idx) => {
    const next = { ...(idx.items[id] ?? {}) };
    delete next.trashPath;
    delete next.trashedAt;
    idx.items[id] = next;
  });
  return true;
}

/** 永久删除只对回收站里的条目开放：库内文件必须先回收，避免误删 */
export function purgeItem(root: string, id: string): boolean {
  const meta = readIndex(root).items[id];
  if (!meta?.trashPath) return false;
  rmSync(join(libraryDir(root), meta.trashPath), { force: true });
  mutateIndex(root, (idx) => {
    delete idx.items[id];
    idx.shares = idx.shares.filter((s) => s.id !== id);
  });
  return true;
}

export function markOpened(root: string, id: string): boolean {
  const parsed = parseId(id);
  if (!parsed || parsed.dir === 'trash') return false;
  if (!existsSync(absOf(root, parsed.dir, parsed.name))) return false;
  mutateIndex(root, (index) => {
    index.items[id] = { ...(index.items[id] ?? {}), openedAt: Date.now() };
  });
  return true;
}

/** 简介文案：给「最近打开」那行副标题用，避免前端自己猜文件类型 */
export function describeKind(name: string): string {
  const kind = kindOf(name);
  if (kind === 'sheet') return '表格';
  if (kind === 'doc') return '文档';
  if (kind === 'html') return '网页';
  if (kind === 'text') return '文本';
  return '文件';
}