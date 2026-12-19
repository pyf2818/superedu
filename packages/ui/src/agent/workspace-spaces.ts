/**
 * 工作空间：本机上已连接过的文件夹。
 *
 * 为什么列表放在本地：空间就是「这台电脑上的某个目录」，路径本身带机器属性；
 * 服务端只保留「当前生效的是哪一个」（绑定），用来给 Agent 起沙箱。
 * 每个空间下面挂自己的对话历史（见 history.ts），换空间就换一套记录。
 */
import { computed, reactive } from 'vue';
import { bindWorkspace, fetchWorkspaceBinding, unbindWorkspace } from '@superedu/sdk';
import { refreshHistory } from './history.ts';

export interface WorkspaceSpace {
  id: string;
  /** 本机绝对路径 */
  path: string;
  /** 末段目录名，界面上只显示这个，完整路径放 title */
  name: string;
  addedAt: number;
}

interface StoreShape { activeId: string; items: WorkspaceSpace[] }

const STORAGE_KEY = 'superedu:workspace-spaces';

function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || trimmed || path;
}

function read(): StoreShape {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { activeId: '', items: [] };
    const parsed = JSON.parse(raw) as Partial<StoreShape>;
    const items = Array.isArray(parsed.items) ? parsed.items.filter((item) => item && item.path) : [];
    return { activeId: parsed.activeId ?? '', items };
  } catch {
    return { activeId: '', items: [] };
  }
}

function write(next: StoreShape): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* 配额不足时只保留内存状态 */ }
}

export const workspaceSpaces = reactive<StoreShape>(read());

// 别的窗口（点工作伙伴会开新窗口）改了空间列表就跟着重载：否则新窗口建的空间在这边看不见
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key && event.key !== STORAGE_KEY) return;
    const next = read();
    workspaceSpaces.items = next.items;
    workspaceSpaces.activeId = next.activeId;
  });
}

/** 当前空间：没有激活记录时回落到列表第一个 */
export const activeSpace = computed<WorkspaceSpace | null>(() => {
  const hit = workspaceSpaces.items.find((item) => item.id === workspaceSpaces.activeId);
  return hit ?? workspaceSpaces.items[0] ?? null;
});

function commit(items: WorkspaceSpace[], activeId: string): void {
  workspaceSpaces.items = items;
  workspaceSpaces.activeId = activeId;
  write({ items, activeId });
}

/** 记一个空间；已存在同路径就复用原来那条，不重复列 */
export function rememberSpace(path: string): WorkspaceSpace {
  const clean = path.trim();
  const existed = workspaceSpaces.items.find((item) => item.path === clean);
  if (existed) {
    commit(workspaceSpaces.items, existed.id);
    return existed;
  }
  const space: WorkspaceSpace = {
    id: 'ws-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
    path: clean,
    name: baseName(clean),
    addedAt: Date.now(),
  };
  commit([space, ...workspaceSpaces.items], space.id);
  return space;
}

/** 从服务端当前绑定同步一次：手工改过后端的绑定也能在列表里看到 */
export async function syncSpacesFromBinding(): Promise<void> {
  try {
    const view = await fetchWorkspaceBinding();
    // 未绑定时 Agent 其实在默认工作区里干活：把它也记成空间。
    // 否则历史写进「回落的第一项」、侧栏按绑定路径匹配不到，记录看着就像凭空消失。
    rememberSpace(view.bound ? view.path : view.defaultPath);
  } catch { /* 读不到就先按本地列表显示 */ }
}

/** 切到某个空间：服务端绑定跟着换，Agent 后续就在这个目录里干活 */
export async function activateSpace(id: string): Promise<{ ok: boolean; message?: string }> {
  const space = workspaceSpaces.items.find((item) => item.id === id);
  if (!space) return { ok: false, message: '这个空间已不在列表里' };
  try {
    await bindWorkspace(space.path);
    commit(workspaceSpaces.items, space.id);
    void refreshHistory(); // 侧栏换成这个目录名下的对话记录
    return { ok: true };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

/** 断开一个空间：删的若是当前空间，回落到剩下的第一个；一个不剩就解绑回默认工作区 */
export async function forgetSpace(id: string): Promise<void> {
  const remaining = workspaceSpaces.items.filter((item) => item.id !== id);
  const wasActive = (activeSpace.value?.id ?? '') === id;
  const nextActive = wasActive ? (remaining[0]?.id ?? '') : workspaceSpaces.activeId;
  commit(remaining, nextActive);
  if (!wasActive) return;
  try {
    const next = remaining[0];
    if (next) await bindWorkspace(next.path);
    else await unbindWorkspace();
    void refreshHistory(); // 断开只是不再列这个目录：记录仍留在该目录下，重连还能看到
  } catch { /* 绑定失败时列表已更新，界面会提示当前目录读取异常 */ }
}