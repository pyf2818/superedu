/**
 * 资料库索引：收藏 / 分组 / 对外链接 / 回收站 / 归属，落盘在 <workspace>/.library/index.json。
 * 只记「用户对文件的元信息」，文件本体仍在 artifacts/ 与 uploads/，不进这个索引。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface LibraryMeta {
  favorite?: boolean;
  group?: string;
  ownerId?: string;
  ownerName?: string;
  createdAt?: number;
  /** 最近一次打开时间：决定「最近打开」排序，与文件 mtime 分开记 */
  openedAt?: number;
  trashedAt?: number;
  /** 回收站里相对 .library 的路径，还原时按它搬回去 */
  trashPath?: string;
}

export interface ShareRecord {
  token: string;
  /** 文件 id：dir:name，例如 artifacts:教案.md */
  id: string;
  name: string;
  createdAt: number;
  expiresAt?: number;
  revokedAt?: number;
}

export interface LibraryIndex {
  version: 1;
  items: Record<string, LibraryMeta>;
  groups: string[];
  shares: ShareRecord[];
}

export function libraryDir(root: string): string {
  return join(root, '.library');
}

export function indexPath(root: string): string {
  return join(libraryDir(root), 'index.json');
}

export function readIndex(root: string): LibraryIndex {
  const file = indexPath(root);
  if (!existsSync(file)) return { version: 1, items: {}, groups: [], shares: [] };
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<LibraryIndex>;
    return {
      version: 1,
      items: parsed.items && typeof parsed.items === 'object' ? parsed.items : {},
      groups: Array.isArray(parsed.groups) ? parsed.groups.filter((g): g is string => typeof g === 'string') : [],
      shares: Array.isArray(parsed.shares) ? parsed.shares : [],
    };
  } catch {
    // 索引坏了不能拖着整个资料库起不来：按空索引继续，文件本体还能列出来
    return { version: 1, items: {}, groups: [], shares: [] };
  }
}

export function writeIndex(root: string, index: LibraryIndex): void {
  const file = indexPath(root);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(index, null, 2), 'utf8');
}

export function mutateIndex<T>(root: string, fn: (index: LibraryIndex) => T): T {
  const index = readIndex(root);
  const out = fn(index);
  writeIndex(root, index);
  return out;
}

/** 同一文件被删多次时，回收站里保留最新一份即可（同名覆盖旧回收件） */
export function moveToTrash(root: string, id: string, abs: string): string {
  const rel = join('trash', id.replace(/[\\/:]/g, '__'));
  const target = join(libraryDir(root), rel);
  mkdirSync(dirname(target), { recursive: true });
  if (existsSync(target)) rmSync(target, { force: true });
  renameSync(abs, target);
  return rel.replace(/\\/g, '/');
}

export function restoreFromTrash(root: string, trashPath: string, abs: string): void {
  const from = join(libraryDir(root), trashPath);
  mkdirSync(dirname(abs), { recursive: true });
  renameSync(from, abs);
}

export function dropTrash(root: string, trashPath: string): void {
  rmSync(join(libraryDir(root), trashPath), { force: true });
}