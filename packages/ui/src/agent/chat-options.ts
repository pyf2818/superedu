/**
 * 对话级选项：专家团（多智能体）、工作空间绑定。
 * 后台执行不是选项：任务一律在服务端跑到终态（提交即转入后台），界面只管显示「几个在后台」。
 * 为什么放在共享状态而不逐层传 props：六个 Agent 入口用的是同一套输入区，口径必须一致。
 */
import { reactive } from 'vue';
import { bindWorkspace, fetchWorkspaceBinding, unbindWorkspace } from '@superedu/sdk';
import { api } from '@superedu/sdk';

export interface ChatOptionsState {
  /** 多智能体协作：开＝按计划分派给子智能体，关＝单智能体顺序执行 */
  team: boolean;
  /** 当前生效的工作目录（服务端判定，绑定失效会回落默认） */
  workspace: string;
  workspaceBound: boolean;
  defaultPath: string;
  workspaceNote: string;
  workspaceLoading: boolean;
}

export const chatOptions = reactive<ChatOptionsState>({
  team: true,
  workspace: '',
  workspaceBound: false,
  defaultPath: '',
  workspaceNote: '',
  workspaceLoading: false,
});

/** 拉一次服务端真相：绑定是否有效、当前目录是哪个，都由服务端说了算 */
export async function refreshWorkspace(): Promise<void> {
  chatOptions.workspaceLoading = true;
  try {
    const view = await fetchWorkspaceBinding();
    chatOptions.workspace = view.path;
    chatOptions.workspaceBound = view.bound;
    chatOptions.defaultPath = view.defaultPath;
    chatOptions.workspaceNote = view.reason ?? '';
  } catch (err) {
    chatOptions.workspaceNote = '读取工作目录失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    chatOptions.workspaceLoading = false;
  }
}

export async function chooseWorkspace(path: string): Promise<{ ok: boolean; message?: string }> {
  chatOptions.workspaceLoading = true;
  try {
    const view = await bindWorkspace(path);
    chatOptions.workspace = view.path;
    chatOptions.workspaceBound = view.bound;
    chatOptions.defaultPath = view.defaultPath;
    chatOptions.workspaceNote = view.reason ?? '';
    return { ok: true };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  } finally {
    chatOptions.workspaceLoading = false;
  }
}

export async function resetWorkspace(): Promise<void> {
  chatOptions.workspaceLoading = true;
  try {
    const view = await unbindWorkspace();
    chatOptions.workspace = view.path;
    chatOptions.workspaceBound = false;
    chatOptions.workspaceNote = '';
  } catch (err) {
    chatOptions.workspaceNote = '恢复默认工作区失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    chatOptions.workspaceLoading = false;
  }
}

/** 提交时带上：后台执行常开（服务端跑到底，界面订阅事件流看过程），团队开关按用户选择 */
export function submitOptions(): { multiAgent: boolean } {
  return { multiAgent: chatOptions.team };
}

/** 后台进行中的任务数：服务端数，界面只显示，不自己维护一份「谁在跑」 */
export const backgroundTasks = reactive({ running: 0 });

export async function refreshBackgroundTasks(): Promise<void> {
  try {
    const res = await api.get<{ background?: number }>('/tasks');
    backgroundTasks.running = res.background ?? 0;
  } catch {
    backgroundTasks.running = 0;
  }
}

/** 工作目录末段名：输入区只显示这一截，完整路径放 title 与面板里 */
export function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || trimmed;
}