/** 目录浏览：只列真实存在的目录，读不了就把原因返回给界面（不返回空列表冒充「这里没东西」） */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, parse, resolve } from 'node:path';
import { extraBindRoots } from './store.ts';

export interface DirEntry { name: string; path: string }
export interface FileEntry { name: string; size: number; mtime: number }

export interface Listing {
  path: string;
  parent: string | null;
  roots: DirEntry[];
  dirs: DirEntry[];
  /** 当前目录下的文件：侧栏「文件空间」直接用它，界面不必再发一次请求 */
  files: FileEntry[];
  error?: string;
  /** 越出允许根目录集合：路由据此返回 403，绝不列出内容 */
  outOfScope?: boolean;
}

const SKIP = new Set(['$recycle.bin', 'system volume information', 'recovery']);
const MAX_FILES = 200;

/** 盘符/挂载根：Windows 逐盘探测，其他平台就一个 / */
export function listRoots(): DirEntry[] {
  if (process.platform !== 'win32') return [{ name: '/', path: '/' }];
  const roots: DirEntry[] = [];
  for (let code = 65; code <= 90; code += 1) {
    const drive = String.fromCharCode(code) + ':\\';
    if (existsSync(drive)) roots.push({ name: drive, path: drive });
  }
  return roots;
}

export function defaultStart(): string {
  return homedir();
}

/** 可浏览根目录集合：用户主目录 + 已绑定工作区 + 默认工作区 + 配置根目录（SUPEREDU_WORKSPACE_ROOTS） */
export function browseRoots(extra: Array<string | null | undefined> = []): string[] {
  const set = [homedir(), ...extraBindRoots()];
  for (const path of extra) if (path) set.push(path);
  return set.filter((p) => p && isAbsolute(p));
}


export function browseDir(raw?: string, allowedRoots: string[] = [homedir()]): Listing {
  const start = raw && raw.trim() ? resolve(raw.trim().replace(/^"(.*)"$/, '$1')) : defaultStart();
  // 越界不列内容：只回「越界」标记，路由据此返回 403
  const lower = (v: string): string => v.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const inScope = allowedRoots.some((root) => {
    const r = lower(resolve(root));
    const p = lower(start);
    return p === r || p.startsWith(r + '/');
  });
  if (!inScope) {
    return { path: start, parent: null, roots: listRoots(), dirs: [], files: [], error: '目录不在可浏览范围内', outOfScope: true };
  }

  const roots = listRoots();
  const parentOf = (p: string): string | null => {
    const parsed = parse(p);
    if (p.length <= parsed.root.length) return null;
    const upper = resolve(join(p, '..'));
    return upper === p ? null : upper;
  };
  if (!existsSync(start)) {
    return { path: start, parent: parentOf(start), roots, dirs: [], files: [], error: '目录不存在或已被移动' };
  }
  try {
    const entries = readdirSync(start, { withFileTypes: true }).filter((entry) => !SKIP.has(entry.name.toLowerCase()));
    const dirs = entries
      .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
      .map((entry) => ({ name: entry.name, path: join(start, entry.name) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
    // 文件按修改时间倒序，取前 200 个：侧栏只看「最近动过的」，翻整盘由「选择目录」对话框负责
    const files = entries
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const full = join(start, entry.name);
        try {
          const stat = statSync(full);
          return { name: entry.name, size: stat.size, mtime: stat.mtimeMs };
        } catch {
          return { name: entry.name, size: 0, mtime: 0 };
        }
      })
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, MAX_FILES);
    return { path: start, parent: parentOf(start), roots, dirs, files };
  } catch (err) {
    return { path: start, parent: parentOf(start), roots, dirs: [], files: [], error: '读不了这个目录：' + (err instanceof Error ? err.message : String(err)) };
  }
}