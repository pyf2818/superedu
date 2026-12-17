/** 资料库视图：扫描 artifacts/ 与 uploads/，叠加索引里的收藏、分组、归属、最近打开与链接数 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { libraryDir, readIndex } from './store.ts';

export type LibraryDir = 'artifacts' | 'uploads' | 'trash';
export type LibraryKind = 'doc' | 'sheet' | 'text' | 'html' | 'binary' | 'pdf' | 'image';
export type LibraryScope = 'all' | 'mine' | 'joined';
export type LibrarySection = 'recent' | 'favorite' | 'artifacts' | 'docs' | 'uploads' | 'links' | 'trash' | 'group';

export interface LibraryItem {
  id: string;
  name: string;
  dir: LibraryDir;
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

export interface ListInput {
  section?: LibrarySection;
  group?: string;
  scope?: LibraryScope;
  q?: string;
  type?: string;
  actorId?: string;
  limit?: number;
  /** 历史共享根目录：旧数据不搬走，列表按需把它「读」进来（只读，归属判定不因此放宽） */
  extraRoot?: string;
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

export const EDITABLE = new Set(['.md', '.markdown', '.txt', '.csv', '.tsv', '.json', '.html', '.htm']);
/** 库里允许出现的附件后缀：可编辑的文本 + Office/PDF/图片/压缩包，上传后都会被 readAll 扫出来 */
export const VISIBLE_EXT = new Set([
  '.md', '.markdown', '.txt', '.csv', '.tsv', '.json', '.html', '.htm', '.xml', '.yaml', '.yml', '.log', '.srt', '.vtt',
  '.docx', '.xlsx', '.pptx', '.pdf', '.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.zip', '.mp3', '.wav', '.mp4',
]);
export const NAME_RE = /^[\w\u4e00-\u9fa5.\-（）() ]+\.(md|markdown|txt|csv|tsv|json|html|htm)$/i;
export const MAX_UPLOAD = 2 * 1024 * 1024;
const MAX_SCAN = 200 * 1024;

export function idOf(dir: LibraryDir, name: string): string {
  return dir + ':' + name;
}

export function parseId(id: string): { dir: LibraryDir; name: string } | null {
  const at = String(id ?? '').indexOf(':');
  if (at < 0) return null;
  const dir = id.slice(0, at) as LibraryDir;
  const name = id.slice(at + 1);
  if (!['artifacts', 'uploads', 'trash'].includes(dir)) return null;
  if (!name || name !== basename(name) || /[\\/]/.test(name)) return null;
  return { dir, name };
}

export function kindOf(name: string): LibraryKind {
  const ext = extname(name).toLowerCase();
  if (ext === '.xlsx' || ext === '.csv' || ext === '.tsv') return 'sheet';
  if (ext === '.docx') return 'doc';
  if (ext === '.html' || ext === '.htm') return 'html';
  if (ext === '.md' || ext === '.markdown' || ext === '.txt' || ext === '.json') return 'text';
  if (ext === '.pdf') return 'pdf';
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'].includes(ext)) return 'image';
  return 'binary';
}

export function absOf(root: string, dir: LibraryDir, name: string): string {
  if (dir === 'trash') return join(libraryDir(root), 'trash', name);
  return join(root, dir, name);
}

/** 回收站里的文件名带 dir__ 前缀：还原时靠它找回原目录 */
export function trashNameOf(dir: LibraryDir, name: string): string {
  return (dir + '__' + name).replace(/[\\/:]/g, '_');
}

export function excerptOf(abs: string, maxChars = 80): string {
  try {
    // 只对文本类抽摘要：二进制按 utf8 读会得到乱码，宁可为空也不显示一堆问号
    if (!EDITABLE.has(extname(abs).toLowerCase())) return '';
    if (statSync(abs).size > MAX_SCAN) return '';
    const text = readFileSync(abs, 'utf8');
    const line = text.split('\n').map((l) => l.trim()).find((l) => l.length > 0) ?? '';
    return line.length > maxChars ? line.slice(0, maxChars) + '…' : line;
  } catch {
    return '';
  }
}

/** 同名文件按 -2、-3 递增，绝不在用户没同意时覆盖已有文件 */
export function uniqueName(root: string, dir: LibraryDir, name: string): string {
  const ext = extname(name);
  const base = name.slice(0, name.length - ext.length);
  let candidate = name;
  for (let i = 2; i < 100 && existsSync(absOf(root, dir, candidate)); i += 1) {
    candidate = base + '-' + i + ext;
  }
  return candidate;
}

export function readAll(root: string): LibraryItem[] {
  const index = readIndex(root);
  const now = Date.now();
  const items: LibraryItem[] = [];
  const shareCount = new Map<string, number>();
  for (const share of index.shares) {
    if (share.revokedAt) continue;
    if (share.expiresAt && share.expiresAt < now) continue;
    shareCount.set(share.id, (shareCount.get(share.id) ?? 0) + 1);
  }
  for (const dir of ['artifacts', 'uploads'] as const) {
    let names: string[] = [];
    try { names = readdirSync(join(root, dir)); } catch { continue; }
    for (const name of names) {
      const abs = join(root, dir, name);
      try {
        const stat = statSync(abs);
        if (!stat.isFile() || !VISIBLE_EXT.has(extname(name).toLowerCase())) continue;
        const meta = index.items[idOf(dir, name)] ?? {};
        items.push({
          id: idOf(dir, name), name, dir, kind: kindOf(name), size: stat.size,
          updatedAt: stat.mtimeMs, createdAt: meta.createdAt ?? stat.mtimeMs,
          favorite: Boolean(meta.favorite), group: meta.group ?? '', trashed: false,
          ownerId: meta.ownerId ?? '', ownerName: meta.ownerName ?? '',
          openedAt: meta.openedAt ?? 0, shares: shareCount.get(idOf(dir, name)) ?? 0,
          excerpt: excerptOf(abs), url: '/api/v1/artifacts/' + encodeURIComponent(name) + '/raw',
        });
      } catch { /* 单个文件坏掉不影响整库 */ }
    }
  }
  // 回收站：文件已挪走，靠索引里的 trashPath 还原
  for (const [id, meta] of Object.entries(index.items)) {
    if (!meta.trashPath) continue;
    const parsed = parseId(id);
    const abs = join(libraryDir(root), meta.trashPath);
    let size = 0;
    try { size = statSync(abs).size; } catch { continue; }
    items.push({
      id, name: parsed?.name ?? id, dir: 'trash', kind: kindOf(parsed?.name ?? id), size,
      updatedAt: meta.trashedAt ?? 0, createdAt: meta.createdAt ?? 0, favorite: false,
      group: meta.group ?? '', trashed: true, ownerId: meta.ownerId ?? '', ownerName: meta.ownerName ?? '',
      openedAt: 0, shares: 0, excerpt: '', url: '',
    });
  }
  return items;
}

function hitQuery(item: LibraryItem, root: string, q: string): boolean {
  if (!q) return true;
  if (item.name.toLowerCase().includes(q)) return true;
  if (item.trashed) return false;
  try {
    const abs = absOf(root, item.dir, item.name);
    if (statSync(abs).size > MAX_SCAN) return false;
    return readFileSync(abs, 'utf8').toLowerCase().includes(q);
  } catch {
    return false;
  }
}

export function listLibrary(root: string, input: ListInput = {}): LibraryView {
  const section = input.section ?? 'recent';
  const scope = input.scope ?? 'all';
  const q = String(input.q ?? '').trim().toLowerCase();
  const own = readAll(root);
  // 历史共享根按需只读合并：旧数据不搬走，但列表里还能看见；同 id 时本根优先
  const all = input.extraRoot && input.extraRoot !== root
    ? [...own, ...readAll(input.extraRoot).filter((item) => !own.some((o) => o.id === item.id))]
    : own;
  const live = all.filter((item) => !item.trashed);
  const editable = (i: LibraryItem): boolean => ['doc', 'sheet', 'text', 'html'].includes(i.kind);
  const byScope = (list: LibraryItem[]): LibraryItem[] => {
    if (scope === 'mine') return list.filter((i) => i.ownerId === (input.actorId ?? ''));
    // 无归属的历史文件也归到「我参与的」：不冒充成我创建的
    if (scope === 'joined') return list.filter((i) => i.ownerId !== (input.actorId ?? ''));
    return list;
  };
  const byType = (list: LibraryItem[]): LibraryItem[] => (input.type ? list.filter((i) => i.kind === input.type) : list);

  let pool: LibraryItem[];
  if (section === 'favorite') pool = live.filter((i) => i.favorite);
  else if (section === 'artifacts') pool = live.filter((i) => i.dir === 'artifacts');
  else if (section === 'uploads') pool = live.filter((i) => i.dir === 'uploads');
  else if (section === 'docs') pool = live.filter(editable);
  else if (section === 'links') pool = live.filter((i) => i.shares > 0);
  else if (section === 'trash') pool = all.filter((i) => i.trashed);
  else if (section === 'group') pool = live.filter((i) => i.group === (input.group ?? ''));
  else pool = live;

  const searched = byType(byScope(pool)).filter((i) => hitQuery(i, root, q));
  const sorted = searched.sort((a, b) => (b.openedAt || b.updatedAt) - (a.openedAt || a.updatedAt));
  // 最近是一份速览，不是全量仓库：默认只给 40 条；其他分区按 200 条；都受 500 条上限约束
  const limit = Math.min(Math.max(input.limit ?? (section === 'recent' ? 40 : 200), 1), 500);

  return {
    items: sorted.slice(0, limit),
    counts: {
      all: live.length,
      artifacts: live.filter((i) => i.dir === 'artifacts').length,
      docs: live.filter(editable).length,
      uploads: live.filter((i) => i.dir === 'uploads').length,
      favorite: live.filter((i) => i.favorite).length,
      links: live.filter((i) => i.shares > 0).length,
      trash: all.filter((i) => i.trashed).length,
    },
    groups: readIndex(root).groups.map((name) => ({ name, count: live.filter((i) => i.group === name).length })),
    section,
    scope,
    truncated: searched.length > limit,
    note: '「最近」按你最后一次打开或修改排序；搜索同时看文件名与正文（文本类，单文件超过 200KB 不扫正文）。',
  };
}