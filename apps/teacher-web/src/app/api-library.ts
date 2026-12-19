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
  /** 返回条数上限（后端夹在 1..500）；不传时「最近」只给 40 条 */
  limit?: number;
}

export function fetchLibrary(input: LibraryQuery = {}): Promise<LibraryView> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === 'string' && value) params.set(key, value);
    if (typeof value === 'number' && value > 0) params.set(key, String(value));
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
/* --------------------------------- 多格式上传 / 导出 / 正文（知识库合并后统一走这里） */

export interface ExtractInfo {
  status: 'text' | 'extracted' | 'unsupported';
  note: string;
  chars: number;
}

/** base64 直传：pdf、docx、xlsx、pptx、图片等都能进来；后端按格式抽取正文 */
export function uploadLibraryFileBinary(name: string, dataBase64: string): Promise<{ item: LibraryItem; extract: ExtractInfo }> {
  return api.post('/library/upload-file', { name, dataBase64 });
}

/** 导出原件（浏览器触发下载，二进制安全） */
export function libraryExportUrl(id: string): string {
  return api.url('/library/export?id=' + encodeURIComponent(id));
}

/** 取可检索正文；unsupported 时 text 为空、note 说明原因 */
export function fetchLibraryText(id: string): Promise<{ name: string; text: string; status: ExtractInfo['status']; note: string }> {
  return api.get('/library/text?id=' + encodeURIComponent(id));
}

/** 把本地 File 读成 base64（不带 data: 前缀） */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取本地文件失败：' + file.name));
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}