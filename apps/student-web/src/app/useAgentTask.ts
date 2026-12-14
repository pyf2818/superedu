/** 助学任务状态机：把 SSE 事件流折叠成界面状态，学生端各页面共用这一份实现 */
import { computed, reactive } from 'vue';
import type { AgentEvent, ArtifactRef, Citation, PlanStep, RiskLevel, TaskStatus } from '@superedu/sdk';
import { cancelTask, decideApproval, submitTask, subscribeTaskEvents } from './api-client.ts';
import type { ApprovalDecision, SubmitInput } from './api-client.ts';
import { submitOptions } from '@superedu/ui';

export interface ApprovalView { approvalId: string; level: RiskLevel; action: string; preview: string }

export interface AgentTaskState {
  taskId: string;
  status: TaskStatus;
  plan: PlanStep[];
  events: AgentEvent[];
  artifacts: ArtifactRef[];
  output: string;
  citations: Citation[];
  approval: ApprovalView | null;
  summary: string;
  error: string;
  model: string;
  busy: boolean;
}

export function useAgentTask() {
  const state = reactive<AgentTaskState>({
    taskId: '',
    status: 'created',
    plan: [],
    events: [],
    artifacts: [],
    output: '',
    citations: [],
    approval: null,
    summary: '',
    error: '',
    model: '',
    busy: false,
  });
  let unsubscribe: (() => void) | undefined;

  function reset(): void {
    unsubscribe?.();
    unsubscribe = undefined;
    state.taskId = '';
    state.status = 'created';
    state.plan = [];
    state.events = [];
    state.artifacts = [];
    state.output = '';
    state.citations = [];
    state.approval = null;
    state.summary = '';
    state.error = '';
  }

  function upsert(artifact: ArtifactRef): void {
    const index = state.artifacts.findIndex((item) => item.id === artifact.id);
    if (index >= 0) state.artifacts.splice(index, 1, artifact);
    else state.artifacts.push(artifact);
  }

  function apply(event: AgentEvent): void {
    state.events.push(event);
    if (event.type === 'task.started') {
      state.plan = event.plan;
      state.status = 'running';
      return;
    }
    if (event.type === 'plan.updated') { state.plan = event.steps; return; }
    if (event.type === 'token') { state.output += event.delta; return; }
    if (event.type === 'citation') { state.citations = event.sources; return; }
    if (event.type === 'artifact.created' || event.type === 'artifact.updated') { upsert(event.artifact); return; }
    if (event.type === 'approval.required') {
      state.approval = { approvalId: event.approvalId, level: event.level, action: event.action, preview: event.preview };
      state.status = 'awaiting_approval';
      return;
    }
    if (event.type === 'task.paused') { state.status = 'paused'; return; }
    if (event.type === 'task.completed') {
      state.status = 'completed';
      state.summary = event.summary;
      state.approval = null;
      event.artifacts.forEach(upsert);
      return;
    }
    if (event.type === 'task.failed') {
      state.status = 'failed';
      state.error = event.message;
      state.approval = null;
    }
  }

  async function start(input: SubmitInput): Promise<void> {
    reset();
    state.busy = true;
    try {
      const created = await submitTask({ ...submitOptions(), ...input });
      state.taskId = created.taskId;
      state.model = created.model ?? '';
      unsubscribe = subscribeTaskEvents(created.taskId, apply);
    } catch (err) {
      state.status = 'failed';
      state.error = '提交失败：' + (err instanceof Error ? err.message : String(err)) + '（请确认后端已启动：npm run dev:api）';
    } finally {
      state.busy = false;
    }
  }

  /**
   * 挂上已经在服务端跑起来的任务。
   * 会话接口的顺序是「先建任务、返回任务号、前端再订阅」，事件总线按 seq 重放，
   * 所以晚挂一步不会漏事件。
   */
  function attach(taskId: string, model?: string): void {
    reset();
    state.taskId = taskId;
    state.model = model ?? '';
    state.status = 'running';
    unsubscribe = subscribeTaskEvents(taskId, apply);
  }

  /** 提交阶段就被拒（建会话/发消息失败）：把原因如实写进这一轮，不要静默 */
  function fail(message: string): void {
    state.status = 'failed';
    state.error = message;
  }

  /** 追问已受理：把状态切回运行中，否则上一轮的 completed 会让输入区误以为可以再发 */
  function markRunning(): void {
    state.status = 'running';
    state.error = '';
  }

  async function decide(decision: ApprovalDecision): Promise<void> {
    const current = state.approval;
    if (!current || !state.taskId) return;
    try {
      await decideApproval(state.taskId, current.approvalId, decision);
      state.approval = null;
      state.status = 'running';
    } catch (err) {
      state.error = '审批提交失败：' + (err instanceof Error ? err.message : String(err));
    }
  }

  async function cancel(): Promise<void> {
    if (!state.taskId) return;
    try { await cancelTask(state.taskId); } catch { /* 取消失败不阻塞界面 */ }
  }

  function dispose(): void {
    unsubscribe?.();
    unsubscribe = undefined;
  }

  const active = computed(() => state.busy || state.status === 'running');

  return { state, active, start, attach, fail, markRunning, decide, cancel, reset, dispose };
}
