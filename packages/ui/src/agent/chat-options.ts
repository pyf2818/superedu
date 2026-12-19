export type ExecMode = 'auto' | 'semi' | 'manual';

/**
 * 对话级选项：专家团（多智能体）、工作空间绑定。
 * 后台执行不是选项：任务一律在服务端跑到终态（提交即转入后台），界面订阅事件流看过程。
 * 为什么放在共享状态而不逐层传 props：六个 Agent 入口用的是同一套输入区，口径必须一致。
 */
import { reactive } from 'vue';
import { bindWorkspace, fetchWorkspaceBinding, unbindWorkspace } from '@superedu/sdk';
import { notifyWorkspaceChanged, refreshHistory } from './history.ts';

export interface ChatOptionsState {
  /** 多智能体协作：开＝按计划分派给子智能体，关＝单智能体顺序执行 */
  team: boolean;
  /** 联网搜索：开＝本轮直接给模型 WebSearch / WebFetch，回答可引用外部公开信息 */
  webSearch: boolean;
  /** 执行模式：auto 只问 L3 危险操作；semi 计划先确认+L3 问；manual 每个非只读都问 */
  execMode: ExecMode;
  /** 当前生效的工作目录（服务端判定，绑定失效会回落默认） */
  workspace: string;
  workspaceBound: boolean;
  defaultPath: string;
  workspaceNote: string;
  workspaceLoading: boolean;
}

export const chatOptions = reactive<ChatOptionsState>({
  // 默认单智能体：专家团要用户自己开（对标 claude/codex，子智能体不自动上岗）
  team: false,
  // 联网搜索默认关：不外发查询是默认口径，用户点亮开关才走外部检索
  webSearch: false,
  // 默认全自动：只在 L3 危险操作时问；计划确认属于半自动模式的可选项
  execMode: 'auto',
  workspace: '',
  workspaceBound: false,
  defaultPath: '',
  workspaceNote: '',
  workspaceLoading: false,
});

/** 执行模式持久化到本机：选了 auto 不应被刷新或新建对话重置回 semi 再让人逐步点确认。
 * 界面只保留两档（全部权限 auto / 自动 semi）：旧版本存下的 manual 归一为 semi，否则两档都不高亮还逐步确认。 */
const WEB_SEARCH_KEY = 'superedu:web-search';
try { chatOptions.webSearch = localStorage.getItem(WEB_SEARCH_KEY) === '1'; } catch { /* 读不到就保持默认关 */ }

export function setWebSearch(on: boolean): void {
  chatOptions.webSearch = on;
  try { localStorage.setItem(WEB_SEARCH_KEY, on ? '1' : '0'); } catch { /* 存不下不影响本轮 */ }
}

const EXEC_MODE_KEY = 'superedu:exec-mode';
try {
  const stored = localStorage.getItem(EXEC_MODE_KEY);
  if (stored === 'auto') chatOptions.execMode = 'auto';
  else if (stored === 'semi' || stored === 'manual') chatOptions.execMode = 'semi';
  if (stored === 'manual') localStorage.setItem(EXEC_MODE_KEY, 'semi');
} catch { /* localStorage 不可用时保持默认 semi */ }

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
    notifyWorkspaceChanged(view.path); // 记录跟着目录走：正打开的那段属于旧目录，对话区要清掉
    void refreshHistory(); // 对话记录跟着目录走：换完目录侧栏要换成新空间那一套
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
    notifyWorkspaceChanged(view.path);
    void refreshHistory();
  } catch (err) {
    chatOptions.workspaceNote = '恢复默认工作区失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    chatOptions.workspaceLoading = false;
  }
}

/** 提交时带上：后台执行常开（服务端跑到底，界面订阅事件流看过程），团队开关与执行模式按用户选择。
 * 半自动=计划先确认：semi 才传 planApprovalRequired，auto/manual 不传（manual 走逐动作审批，不再多一层计划卡点）。 */
export function submitOptions(): { multiAgent: boolean; execMode: ExecMode; planApprovalRequired: boolean; webSearch: boolean } {
  const mode: ExecMode = chatOptions.execMode === 'auto' ? 'auto' : 'semi';
  return { multiAgent: chatOptions.team, execMode: mode, planApprovalRequired: mode === 'semi', webSearch: chatOptions.webSearch };
}

/** 工作目录末段名：输入区只显示这一截，完整路径放 title 与面板里 */
export function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || trimmed;
}