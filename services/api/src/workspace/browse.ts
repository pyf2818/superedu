/** 目录浏览：只列真实存在的目录，读不了就把原因返回给界面（不返回空列表冒充「这里没东西」） */
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, parse, resolve } from 'node:path';

export interface DirEntry { name: string; path: string }

export interface Listing {
  path: string;
  parent: string | null;
  roots: DirEntry[];
  dirs: DirEntry[];
  error?: string;
}

const SKIP = new Set(['$recycle.bin', 'system volume information', 'recovery']);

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

export function browseDir(raw?: string): Listing {
  const start = raw && raw.trim() ? resolve(raw.trim().replace(/^"(.*)"$/, '$1')) : defaultStart();
  const roots = listRoots();
  const parentOf = (p: string): string | null => {
    const parsed = parse(p);
    if (p.length <= parsed.root.length) return null;
    const upper = resolve(join(p, '..'));
    return upper === p ? null : upper;
  };
  if (!existsSync(start)) {
    return { path: start, parent: parentOf(start), roots, dirs: [], error: '目录不存在或已被移动' };
  }
  try {
    const dirs = readdirSync(start, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
      .filter((entry) => !SKIP.has(entry.name.toLowerCase()))
      .map((entry) => ({ name: entry.name, path: join(start, entry.name) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
    return { path: start, parent: parentOf(start), roots, dirs };
  } catch (err) {
    return { path: start, parent: parentOf(start), roots, dirs: [], error: '读不了这个目录：' + (err instanceof Error ? err.message : String(err)) };
  }
}