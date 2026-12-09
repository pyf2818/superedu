/** Agent 事件协议（SSE）：前后端唯一契约，新增事件必须先改这里 */
import type { ArtifactRef, Citation, RiskLevel, TaskStatus } from './types.ts';

export interface PlanStep { id: string; title: string; acceptance: string; status: 'todo' | 'doing' | 'done' | 'blocked'; }

export type AgentEvent =
  | { type: 'task.started'; taskId: string; platform: string; plan: PlanStep[] }
  | { type: 'plan.updated'; taskId: string; steps: PlanStep[] }
  | { type: 'thinking.hint'; taskId: string; stage: string }
  | { type: 'token'; taskId: string; delta: string }
  | { type: 'tool.start'; taskId: string; tool: string; argsPreview: string; riskLevel: RiskLevel }
  | { type: 'tool.end'; taskId: string; tool: string; status: 'ok' | 'error'; resultDigest: string; latencyMs: number }
  | { type: 'approval.required'; taskId: string; approvalId: string; level: RiskLevel; action: string; preview: string;
      options: Array<'approve' | 'approve_session' | 'reject' | 'read_only'> }
  | { type: 'artifact.created'; taskId: string; artifact: ArtifactRef }
  | { type: 'artifact.updated'; taskId: string; artifact: ArtifactRef }
  | { type: 'citation'; taskId: string; sources: Citation[] }
  | { type: 'budget.warning'; taskId: string; used: number; limit: number }
  | { type: 'task.paused' | 'task.resumed'; taskId: string; reason?: string }
  | { type: 'task.completed'; taskId: string; summary: string; artifacts: ArtifactRef[] }
  | { type: 'task.failed'; taskId: string; code: string; message: string; retriable: boolean }
  | { type: 'error'; code: string; message: string; retriable: boolean };

export type AgentEventType = AgentEvent['type'];

export function eventTaskId(event: AgentEvent): string | undefined {
  return 'taskId' in event ? event.taskId : undefined;
}

export function isTerminal(status: TaskStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}
