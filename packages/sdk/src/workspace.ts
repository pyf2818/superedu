/** 工作空间绑定：用户在真实磁盘上挑一个目录当 Agent 工作区（服务端校验，越界/系统目录一律拒） */
import { api } from './api.ts';

export interface DirEntry { name: string; path: string }
export interface FileEntry { name: string; size: number; mtime: number }

export interface WorkspaceListing {
  path: string;
  parent: string | null;
  /** 盘符或挂载根：Windows 上是各分区，其他平台是 / */
  roots: DirEntry[];
  dirs: DirEntry[];
  /** 当前目录下的文件（服务端按修改时间倒序，最多 200 个） */
  files: FileEntry[];
  /** 读不了就如实说原因，界面不假装是空目录 */
  error?: string;
}

export interface WorkspaceBinding {
  /** 当前生效的工作目录 */
  path: string;
  /** 是否是用户自己选的目录（false＝默认工作区） */
  bound: boolean;
  defaultPath: string;
  writable: boolean;
  /** 绑定被拒/失效时的原因 */
  reason?: string;
}

export function fetchWorkspaceBinding(): Promise<WorkspaceBinding> {
  return api.get('/workspace/current');
}

export function browseWorkspace(path?: string): Promise<WorkspaceListing> {
  return api.get('/workspace/browse' + (path ? '?path=' + encodeURIComponent(path) : ''));
}

export function bindWorkspace(path: string): Promise<WorkspaceBinding> {
  return api.post('/workspace/bind', { path });
}

export function unbindWorkspace(): Promise<WorkspaceBinding> {
  return api.post('/workspace/unbind');
}

/** 工作空间里当前目录的文件清单（侧栏文件空间用；不传 path 就沿用当前绑定目录） */
export async function fetchWorkspaceFiles(path?: string): Promise<WorkspaceListing> {
  return browseWorkspace(path);
}