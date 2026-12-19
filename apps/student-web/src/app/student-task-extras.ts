/** 学生端在共享任务控制器之上补的四个动作：挂载会话任务、提交失败落态、追问切运行中、记录轮次起点 */
import type { AgentTaskState } from './useAgentTask.ts';

interface Deps {
  state: AgentTaskState;
  reset: () => void;
  subscribe: (taskId: string) => void;
  beginTurn: (prompt: string) => void;
}

export function studentExtras({ state, reset, subscribe, beginTurn }: Deps) {
  /** 挂上已经在服务端跑起来的任务（先建任务再订阅，按 seq 重放不漏事件）。
   *  reset 会清空对话 id，这里在清空后把新的对话 id 一起挂上，问句与答句才落进同一段记录。 */
  function attach(taskId: string, model?: string, conversationId?: string): void {
    reset();
    state.taskId = taskId;
    state.model = model ?? '';
    state.conversationId = conversationId ?? '';
    state.status = 'running';
    subscribe(taskId);
  }

  /** 提交阶段就被拒：把原因写进当前这一轮，不静默 */
  function fail(message: string): void {
    state.status = 'failed';
    state.error = message;
  }

  /** 追问已受理：把状态切回运行中 */
  function markRunning(): void {
    state.status = 'running';
    state.error = '';
  }

  /** 记一轮对话的起点（学生端多轮追问由 useStudioTurns 驱动，轮次仍由本控制器托管以便归档/恢复） */
  function pushTurn(prompt: string): void {
    beginTurn(prompt);
  }

  return { attach, fail, markRunning, pushTurn };
}
