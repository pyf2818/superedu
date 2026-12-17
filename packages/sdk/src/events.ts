/** Agent 事件协议（SSE）：前后端唯一契约，新增事件必须先改这里 */
import type { ArtifactRef, Citation, RiskLevel, TaskStatus } from './types.ts';

export interface PlanStep { id: string; title: string; acceptance: string; status: 'todo' | 'doing' | 'done' | 'blocked'; }

/** 子智能体分派视图：界面按成员聚合展示「谁接了哪一步」，不做二次推断 */
export interface TeamMemberView { agentId: string; agentName: string; role: string; steps: string[] }
export interface TeamAssignmentView { stepId: string; stepTitle: string; agentId: string; agentName: string; role: string }
export interface QuestionChoice { label: string; description?: string }
export interface AgentQuestion { id: string; header: string; question: string; options: QuestionChoice[]; multiSelect?: boolean }

export type AgentEvent =
  | { type: 'task.started'; taskId: string; platform: string; plan: PlanStep[] }
  | { type: 'plan.updated'; taskId: string; steps: PlanStep[] }
  | { type: 'plan.review'; taskId: string; approvalId: string; steps: PlanStep[]; outline: string }
  | { type: 'question.required'; taskId: string; approvalId: string; questions: AgentQuestion[] }
  | { type: 'thinking.hint'; taskId: string; stage: string; elapsedMs?: number }
  | { type: 'token'; taskId: string; delta: string }
  | { type: 'tool.start'; taskId: string; tool: string; argsPreview: string; riskLevel: RiskLevel }
  | { type: 'tool.end'; taskId: string; tool: string; status: 'ok' | 'error'; resultDigest: string; latencyMs: number }
  | { type: 'hook.verify'; taskId: string; target: string; ok: boolean; detail: string }
  | { type: 'context.compacted'; taskId: string; beforeTokens: number; afterTokens: number; savedRatio: number }
  | { type: 'approval.required'; taskId: string; approvalId: string; level: RiskLevel; action: string; preview: string;
      options: Array<'approve' | 'approve_session' | 'reject' | 'read_only'> }
  | { type: 'artifact.created'; taskId: string; artifact: ArtifactRef }
  | { type: 'artifact.updated'; taskId: string; artifact: ArtifactRef }
  | { type: 'citation'; taskId: string; sources: Citation[] }
  /* 子智能体协作：分派 → 成员开工 → 成员进展 → 成员交付（父任务汇总后照常发 task.completed） */
  | { type: 'subagent.plan'; taskId: string; team: TeamMemberView[]; assignments: TeamAssignmentView[] }
  | { type: 'subagent.start'; taskId: string; agentId: string; agentName: string; role: string; stepId: string; stepTitle: string; tools: string[] }
  | { type: 'subagent.progress'; taskId: string; agentId: string; agentName: string; line: string }
  | { type: 'subagent.done'; taskId: string; agentId: string; agentName: string; stepId: string; status: 'ok' | 'blocked'; digest: string; artifacts: string[] }
  | { type: 'budget.warning'; taskId: string; used: number; limit: number }
  | { type: 'task.paused' | 'task.resumed'; taskId: string; reason?: string }
  | { type: 'task.completed'; taskId: string; summary: string; artifacts: ArtifactRef[]; /** needs_revision 也是收尾：带上真实终态，前端不再把「待复核」当「已完成」拖着 */ status?: TaskStatus }
  | { type: 'task.failed'; taskId: string; code: string; message: string; retriable: boolean }
  | { type: 'error'; code: string; message: string; retriable: boolean };

export type AgentEventType = AgentEvent['type'];

export function eventTaskId(event: AgentEvent): string | undefined {
  return 'taskId' in event ? event.taskId : undefined;
}

export function isTerminal(status: TaskStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}
