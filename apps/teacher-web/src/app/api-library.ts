/** 资料库（/materials）接口：列表分区、新建、上传、收藏、分组、回收站、对外链接 */
import { api } from "@superedu/sdk";

/* ------------------------------------------------------ 资料库（/materials：最近/收藏/产物/文档/链接/分组/回收站） */

export type LibraryKind = 'doc' | 'sheet' | 'text' | 'html' | 'binary';
export type LibrarySection = 'recent' | 'favorite' | 'artifacts' | 'docs' | 'uploads' | 'links' | 'trash' | 'group';
export type LibraryScope = 'all' | 'mine' | 'joined';

export interface LibraryItem {
  id: string;
  name: string;
  dir: 'artifacts' | 'uploads' | 'trash';
  kind: LibraryKind;
  size: number;
  updatedAt: number;
  createdAt: number;
  favorite: boolean;
  group: string;
  trashed: boolean;
  ownerId: string;
  ownerName: string;
  openedAt: number;
  shares: number;
  excerpt: string;
  url: string;
}

export interface LibraryView {
  items: LibraryItem[];
  counts: { all: number; artifacts: number; docs: number; uploads: number; favorite: number; links: number; trash: number };
  groups: Array<{ name: string; count: number }>;
  section: LibrarySection;
  scope: LibraryScope;
  note: string;
  truncated: boolean;
}

export interface LibraryQuery {
  section?: LibrarySection;
  group?: string;
  scope?: LibraryScope;
  q?: string;
  type?: string;
}

export function fetchLibrary(input: LibraryQuery = {}): Promise<LibraryView> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === 'string' && value) params.set(key, value);
  }
  const qs = params.toString();
  return api.get('/library' + (qs ? '?' + qs : ''));
}

export function createLibraryDoc(kind: 'doc' | 'sheet', name: string): Promise<{ item: LibraryItem }> {
  return api.post('/library/docs', { kind, name });
}

export function uploadLibraryFile(name: string, text: string): Promise<{ item: LibraryItem; overwritten: boolean }> {
  return api.post('/library/upload', { name, text });
}

export function setLibraryFavorite(id: string, favorite: boolean): Promise<{ item: LibraryItem }> {
  return api.post('/library/favorite', { id, favorite });
}

export function setLibraryGroup(id: string, group: string): Promise<{ item: LibraryItem }> {
  return api.post('/library/group', { id, group });
}

export function libraryGroups(action: 'create' | 'rename' | 'delete', name: string, to?: string): Promise<{ groups: Array<{ name: string; count: number }> }> {
  return api.post('/library/groups', { action, name, to });
}

export function trashLibraryItem(id: string): Promise<{ item: LibraryItem }> {
  return api.post('/library/trash', { id });
}

export function restoreLibraryItem(id: string): Promise<{ item: LibraryItem }> {
  return api.post('/library/restore', { id });
}

export function purgeLibraryItem(id: string): Promise<{ ok: boolean }> {
  return api.post('/library/purge', { id });
}

export function markLibraryOpened(id: string): Promise<{ ok: boolean }> {
  return api.post('/library/open', { id });
}

export interface LibraryShare { token: string; id: string; name: string; createdAt: number; expiresAt: number; active: boolean }

export function fetchLibraryShares(id?: string): Promise<{ items: LibraryShare[] }> {
  return api.get('/library/shares' + (id ? '?id=' + encodeURIComponent(id) : ''));
}

export function createLibraryShare(id: string, days = 0): Promise<{ token: string; expiresAt: number; url: string }> {
  return api.post('/library/share', { id, days });
}

export function revokeLibraryShare(token: string): Promise<{ ok: boolean }> {
  return api.post('/library/share/revoke', { token });
}
