/** 审批门：L3 动作挂起等待人工决定；支持「本次会话内批准」避免反复打扰 */
import type { ApprovalDecision, ApprovalRequest } from '../core/types.ts';
import type { RiskLevel } from '../../../packages/sdk/src/index.ts';

export interface AskInput { taskId: string; level: RiskLevel; action: string; preview: string }

export interface ApprovalGate {
  ask(input: AskInput): Promise<{ approvalId: string; decision: ApprovalDecision }>;
  decide(approvalId: string, decision: ApprovalDecision): boolean;
  pendingOf(taskId: string): ApprovalRequest | undefined;
  sessionApproved(taskId: string, tool: string): boolean;
  rememberSession(taskId: string, tool: string): void;
}

const OPTIONS: ApprovalRequest['options'] = ['approve', 'approve_session', 'reject', 'read_only'];

interface Waiting { taskId: string; tool: string; req: ApprovalRequest; resolve: (r: { approvalId: string; decision: ApprovalDecision }) => void }

export function createApprovalGate(onAsk: (req: ApprovalRequest & { taskId: string }) => void): ApprovalGate {
  const waiting = new Map<string, Waiting>();
  const session = new Set<string>();
  let seq = 0;
  return {
    ask(input) {
      seq += 1;
      const approvalId = 'ap-' + seq;
      const req: ApprovalRequest = { approvalId, level: input.level, action: input.action, preview: input.preview, options: OPTIONS };
      // 先把等待者登记好再问：界面可能同步作答（测试、脚本、自动拒绝），
      // 若先问后登记，同步调用的 decide() 会找不到等待者，ask() 永远不返回。
      const answer = new Promise<{ approvalId: string; decision: ApprovalDecision }>((resolve) => {
        waiting.set(approvalId, { taskId: input.taskId, tool: input.action, req, resolve });
      });
      onAsk({ ...req, taskId: input.taskId });
      return answer;
    },
    decide(approvalId, decision) {
      const item = waiting.get(approvalId);
      if (!item) return false;
      waiting.delete(approvalId);
      item.resolve({ approvalId, decision });
      return true;
    },
    pendingOf(taskId) {
      for (const item of waiting.values()) if (item.taskId === taskId) return item.req;
      return undefined;
    },
    sessionApproved(taskId, tool) {
      return session.has(taskId + '|' + tool);
    },
    rememberSession(taskId, tool) {
      session.add(taskId + '|' + tool);
    },
  };
}

export function describeAction(tool: string, level: RiskLevel, args: Record<string, unknown>): string {
  return '[' + level + '] ' + tool + ' ' + JSON.stringify(args).slice(0, 160);
}
