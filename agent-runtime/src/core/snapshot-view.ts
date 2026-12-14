/** 事件 → 任务快照视图：计划由事件驱动回填，快照不额外保存一份「真相」 */
import type { AgentEvent } from '../../../packages/sdk/src/index.ts';

export interface PlanCarrier { plan: unknown[] }

/** 只处理与计划视图有关的事件，其余交给各自的消费方 */
export function applyPlanEvent(target: PlanCarrier, event: AgentEvent): void {
  if (event.type === 'task.started') target.plan = event.plan;
  else if (event.type === 'plan.updated') target.plan = event.steps;
}