/** 审批门：L3 动作挂起等待人工决定；支持「本次会话内批准」避免反复打扰 */
import { randomBytes } from 'node:crypto';
import type { ApprovalDecision, ApprovalRequest } from '../core/types.ts';
import type { RiskLevel } from '../../../packages/sdk/src/index.ts';

/** 审批等待上限：没人点确认也不能让任务永远挂在 awaiting_approval，超时按拒绝处理 */
export const APPROVAL_TIMEOUT_MS = 5 * 60_000;

export interface AskInput { taskId: string; level: RiskLevel; action: string; preview: string }

export interface ApprovalGate {
  ask(input: AskInput): Promise<{ approvalId: string; decision: ApprovalDecision }>;
  /** 决定审批：taskId 与 approvalId 必须同时对上，否则拒绝（防跨任务劫持） */
  decide(taskId: string, approvalId: string, decision: ApprovalDecision): boolean;
  pendingOf(taskId: string): ApprovalRequest | undefined;
  /** 会话级放行按（工具名 + 参数指纹）记账：同工具换参数要重新确认 */
  sessionApproved(taskId: string, tool: string, argsKey: string): boolean;
  rememberSession(taskId: string, tool: string, argsKey: string): void;
}

const OPTIONS: ApprovalRequest['options'] = ['approve', 'approve_session', 'reject', 'read_only'];

interface Waiting {
  taskId: string;
  tool: string;
  req: ApprovalRequest;
  resolve: (r: { approvalId: string; decision: ApprovalDecision }) => void;
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * 审批号必须是不可预测的随机串：自增序号（ap-1/ap-2/…）可被枚举猜到，
 * 猜到别人的审批号就能去批他任务上挂起的动作。
 */
function newApprovalId(): string {
  return 'ap-' + randomBytes(16).toString('hex');
}

/** 稳定序列化：键排序后拼 JSON，保证同内容同指纹（键序不同的等价参数视为同一动作） */
function stableJson(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') {
    const text = JSON.stringify(value) as string | undefined;
    return text === undefined ? 'null' : text;
  }
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return '{' + entries.map(([k, v]) => JSON.stringify(k) + ':' + stableJson(v)).join(',') + '}';
}

/** 参数指纹：稳定序列化后截断，用作「本次会话内批准」的记账粒度 */
export function argsFingerprint(args: Record<string, unknown>): string {
  return stableJson(args).slice(0, 200);
}

/** 会话放行的记账键：任务 + 工具 + 参数指纹，缺一不可 */
function sessionKey(taskId: string, tool: string, argsKey: string): string {
  return taskId + '|' + tool + '|' + argsKey;
}

export function createApprovalGate(
  onAsk: (req: ApprovalRequest & { taskId: string }) => void,
  onExpire?: (req: ApprovalRequest & { taskId: string }) => void,
  timeoutMs: number = APPROVAL_TIMEOUT_MS,
): ApprovalGate {
  const waiting = new Map<string, Waiting>();
  const session = new Set<string>();
  return {
    ask(input) {
      const approvalId = newApprovalId();
      const req: ApprovalRequest = { approvalId, level: input.level, action: input.action, preview: input.preview, options: OPTIONS };
      // 先把等待者登记好再问：界面可能同步作答（测试、脚本、自动拒绝），
      // 若先问后登记，同步调用的 decide() 会找不到等待者，ask() 永远不返回。
      const answer = new Promise<{ approvalId: string; decision: ApprovalDecision }>((resolve) => {
        // 超时兜底：到点没人批就按拒绝收尾，等待项同时摘掉，任务不会被挂死
        const timer = setTimeout(() => {
          const item = waiting.get(approvalId);
          if (!item) return;
          waiting.delete(approvalId);
          item.resolve({ approvalId, decision: 'reject' });
          onExpire?.({ ...req, taskId: input.taskId });
        }, timeoutMs);
        timer.unref?.(); // 定时器不吊住进程
        waiting.set(approvalId, { taskId: input.taskId, tool: input.action, req, resolve, timer });
      });
      onAsk({ ...req, taskId: input.taskId });
      return answer;
    },
    decide(taskId, approvalId, decision) {
      const item = waiting.get(approvalId);
      if (!item) return false;
      // 归属校验：审批号必须属于这个任务，否则就是跨任务劫持。
      // 这里返回 false 且不动等待项——原主人那边照样能批。
      if (item.taskId !== taskId) return false;
      waiting.delete(approvalId);
      if (item.timer) clearTimeout(item.timer);
      item.resolve({ approvalId, decision });
      return true;
    },
    pendingOf(taskId) {
      for (const item of waiting.values()) if (item.taskId === taskId) return item.req;
      return undefined;
    },
    sessionApproved(taskId, tool, argsKey) {
      return session.has(sessionKey(taskId, tool, argsKey));
    },
    rememberSession(taskId, tool, argsKey) {
      session.add(sessionKey(taskId, tool, argsKey));
    },
  };
}

export function describeAction(tool: string, level: RiskLevel, args: Record<string, unknown>): string {
  return '[' + level + '] ' + tool + ' ' + JSON.stringify(args).slice(0, 160);
}
