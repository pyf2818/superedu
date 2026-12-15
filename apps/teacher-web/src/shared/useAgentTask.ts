/** 任务状态机：把 SSE 事件流折叠成界面需要的状态，视图不再自己拼事件 */
import { computed, reactive, shallowRef } from 'vue';
import type { AgentEvent, ArtifactRef, Citation, PlanStep, RiskLevel, TaskStatus } from '@superedu/sdk';
import { continueTaskRun } from '@superedu/sdk';
import { cancelTask, decideApproval, submitTask, subscribeTaskEvents } from '../app/api-client.ts';
import type { ApprovalDecision, SubmitInput } from '../app/api-client.ts';
import { submitOptions } from '@superedu/ui';

export interface ApprovalView { approvalId: string; level: RiskLevel; action: string; preview: string }

/** 一轮对话：记下起点，渲染时按轮次切开正文与事件（同一任务里连续追问时用） */
export interface AgentTurn { prompt: string; startOutput: number; startEvent: number }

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
  /** 事件流断开时的提示：界面据此显示「连接中断，点击重连」，不假装还在执行 */
  streamError: string;
}

const TERMINAL: TaskStatus[] = ['completed', 'failed', 'cancelled'];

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
    streamError: '',
  });
  const turns = shallowRef<AgentTurn[]>([]);
  let unsubscribe: (() => void) | undefined;
  /** 已收到的最后一帧序号：重连与追问都从这里续，不重放旧事件 */
  let lastSeq = 0;

  function subscribe(taskId: string): void {
    unsubscribe?.();
    state.streamError = '';
    unsubscribe = subscribeTaskEvents(
      taskId,
      (event, seq) => {
        if (seq > lastSeq) lastSeq = seq;
        apply(event);
      },
      () => { state.streamError = '连接中断，点击重连'; },
      lastSeq,
    );
  }

  /** 断流后手动重连：同一任务号 + 已收帧序号，服务端只补发新帧 */
  function reconnect(): void {
    if (!state.taskId) return;
    subscribe(state.taskId);
  }

  function reset(): void {
    unsubscribe?.();
    unsubscribe = undefined;
    lastSeq = 0;
    state.streamError = '';
    turns.value = [];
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

  function beginTurn(prompt: string): void {
    turns.value = [...turns.value, {
      prompt,
      startOutput: state.output.length,
      startEvent: state.events.length,
    }];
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

  /** 新对话：先清空再提交；失败时保留原因，界面据此显示错误条 */
  async function start(input: SubmitInput): Promise<boolean> {
    reset();
    beginTurn(input.prompt);
    state.busy = true;
    try {
      const created = await submitTask({ ...submitOptions(), ...input });
      state.taskId = created.taskId;
      state.model = created.model ?? '';
      subscribe(created.taskId);
      return true;
    } catch (err) {
      state.status = 'failed';
      state.error = '提交失败：' + (err instanceof Error ? err.message : String(err)) + '（请确认服务已启动：npm run dev:api）';
      return false;
    } finally {
      state.busy = false;
    }
  }

  /**
   * 同一任务内继续追问：走服务端续跑接口，计划、产物与对话都接着上一轮，不清空既有状态。
   * 任务号不变，事件流在终态时已被客户端关闭，这里按已收帧序号重新挂上。
   */
  async function followUp(prompt: string, reasoningEffort?: 'low' | 'medium' | 'high'): Promise<boolean> {
    if (!state.taskId) return false;
    beginTurn(prompt);
    state.status = 'running';
    state.error = '';
    state.busy = true;
    try {
      await continueTaskRun(state.taskId, { prompt, ...(reasoningEffort ? { reasoningEffort } : {}) });
      subscribe(state.taskId);
      return true;
    } catch (err) {
      // 网络类失败（fetch 抛 TypeError，无 status 字段）：后端可能已受理、任务还在跑，不能判终态——
      // 保留 running、重挂监听等补帧；后端明确报错（ApiError 带 status）才是真失败
      const network = !(err instanceof Error && 'status' in err && ((err as { status?: number }).status ?? 0) > 0);
      if (network && state.taskId) {
        state.status = 'running';
        state.streamError = '追问请求中断，重连中';
        subscribe(state.taskId);
        return true;
      }
      state.status = 'failed';
      state.error = '追问失败：' + (err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      state.busy = false;
    }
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

  /** 按轮次切片：每轮只显示自己那部分正文与事件，两轮不会混成一段 */
  function slices(): Array<{ prompt: string; output: string; events: AgentEvent[] }> {
    const list = turns.value;
    return list.map((turn, index) => {
      const next = list[index + 1];
      const endOutput = next ? next.startOutput : state.output.length;
      const endEvent = next ? next.startEvent : state.events.length;
      return {
        prompt: turn.prompt,
        output: state.output.slice(turn.startOutput, endOutput),
        events: state.events.slice(turn.startEvent, endEvent),
      };
    });
  }

  const active = computed(() => !TERMINAL.includes(state.status));

  return { state, active, turns, start, followUp, decide, cancel, reset, dispose, reconnect, slices };
}
