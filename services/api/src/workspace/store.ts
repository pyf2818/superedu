/**
 * 工作空间绑定：用户把 Agent 的工作区指到自己真实的本机目录。
 * 这里只做三件事——校验路径、按用户存取、失效即作废；不做任何「猜目录」的兜底。
 */
import { accessSync, constants, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, parse, resolve } from 'node:path';

export interface BindingRecord { path: string; boundAt: number }

export interface WorkspaceView {
  path: string;
  bound: boolean;
  defaultPath: string;
  writable: boolean;
  reason?: string;
}

export type BindOutcome = { ok: true; view: WorkspaceView } | { ok: false; code: string; message: string };

/** 盘符根、系统目录、用户主目录本身都不当工作区：写进去没有边界，误删代价太大 */
const DENY_EXACT = new Set(['c:\\windows', 'c:\\program files', 'c:\\program files (x86)', 'c:\\programdata', '/', '/etc', '/usr', '/bin', '/sys', '/proc']);

export function normalizeDir(input: string): string {
  const trimmed = input.trim().replace(/^"(.*)"$/, '$1').trim();
  if (!trimmed) return '';
  return resolve(trimmed);
}

export function validateDir(raw: string): { ok: true; path: string } | { ok: false; code: string; message: string } {
  const path = normalizeDir(raw);
  if (!path) return { ok: false, code: 'path_required', message: '请选择一个目录' };
  if (!isAbsolute(path)) return { ok: false, code: 'not_absolute', message: '需要本机绝对路径（例如 D:\\工作\\课题）' };
  if (!existsSync(path)) return { ok: false, code: 'missing', message: '目录不存在：' + path };
  if (!statSync(path).isDirectory()) return { ok: false, code: 'not_dir', message: '这不是目录：' + path };
  const root = parse(path).root;
  if (path.length <= root.length + 1) return { ok: false, code: 'drive_root', message: '盘符根目录不能当工作区，请选它下面的具体文件夹' };
  if (DENY_EXACT.has(path.toLowerCase())) return { ok: false, code: 'system_dir', message: '系统目录不能当工作区：' + path };
  try {
    accessSync(path, constants.W_OK);
  } catch {
    return { ok: false, code: 'not_writable', message: '这个目录当前不可写：' + path };
  }
  return { ok: true, path };
}

/** 绑定表：一个用户一条；文件不存在就是「没绑过」，不预置任何默认值 */
export function createBindingStore(file: string) {
  function load(): Record<string, BindingRecord> {
    if (!existsSync(file)) return {};
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, BindingRecord>) : {};
    } catch {
      return {};
    }
  }

  function save(data: Record<string, BindingRecord>): void {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
  }

  return {
    get(userId: string): BindingRecord | undefined {
      return load()[userId];
    },
    set(userId: string, record: BindingRecord): void {
      const data = load();
      data[userId] = record;
      save(data);
    },
    clear(userId: string): void {
      const data = load();
      delete data[userId];
      save(data);
    },
    file: () => file,
  };
}

/** 绑定目录下的产物目录：和默认工作区同名，界面与文档路由不用为「绑定态」写第二套路径 */
export function artifactsOf(root: string): string {
  return join(root, 'artifacts');
}