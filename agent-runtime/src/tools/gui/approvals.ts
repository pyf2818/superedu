/**
 * GUI 动作级审批（G4）：L3 动作（提交类）跑到一半要停住，等人点头再继续。
 *
 * 为什么不复用任务审批：任务审批绑在 runtime 的任务生命周期上；GUI 执行是一次性 HTTP 调用，
 * 需要一个「同一请求里挂起、由另一个请求放行」的通道。于是这里做一个极小的 broker：
 *  - request() 返回 Promise，执行侧 await 它，页面和数据都停在这一步，不会先点后问；
 *  - decide() 只能命中同 runId 的挂起项，别的运行批不了这一单；
 *  - 超时（默认 120s）自动按拒绝处理，宁可不动也不擅自提交；
 *  - 挂起数量有上限，防止有人刷接口把内存堆满。
 *
 * 进程内存储：本项目是单进程服务（deploy/start.mjs 单实例），多实例部署需要换成共享存储，这一点在文档里写明。
 */
import type { GuiAction } from './action-space.ts';

export type GuiApprovalStatus = 'pending' | 'approved' | 'rejected' | 'timeout';

export interface GuiApproval {
  id: string;
  runId: string;
  action: string;
  target: string;
  text: string;
  url: string;
  createdAt: string;
  status: GuiApprovalStatus;
  decidedBy: string;
  decidedAt: string;
}

export type DecideResult = { ok: true; approval: GuiApproval } | { ok: false; error: string };

export interface GuiApprovalBroker {
  request(input: { id: string; runId: string; action: GuiAction; url: string }, timeoutMs?: number): Promise<boolean>;
  decide(runId: string, approvalId: string, decision: 'approve' | 'reject', actor: string): DecideResult;
  list(): GuiApproval[];
  pending(runId?: string): GuiApproval[];
  /** 服务停止时把还在等的都按拒绝处理，别让请求悬着 */
  settleAll(): void;
}

interface Slot {
  approval: GuiApproval;
  resolve: (approved: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

const DEFAULT_TIMEOUT_MS = 120000;
const MAX_PENDING = 20;
const KEEP_DECIDED = 50;

export function createGuiApprovalBroker(opts: { timeoutMs?: number } = {}): GuiApprovalBroker {
  const slots = new Map<string, Slot>();
  const decided: GuiApproval[] = [];

  const remember = (approval: GuiApproval): void => {
    decided.push(approval);
    while (decided.length > KEEP_DECIDED) decided.shift();
  };

  const settle = (id: string, approved: boolean, status: GuiApprovalStatus, actor: string): DecideResult => {
    const slot = slots.get(id);
    if (!slot) return { ok: false, error: 'approval_not_found' };
    clearTimeout(slot.timer);
    slots.delete(id);
    slot.approval.status = status;
    slot.approval.decidedBy = actor;
    slot.approval.decidedAt = new Date().toISOString();
    remember(slot.approval);
    slot.resolve(approved);
    return { ok: true, approval: slot.approval };
  };

  return {
    request(input, timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS) {
      if (slots.size >= MAX_PENDING) return Promise.resolve(false);
      const approval: GuiApproval = {
        id: input.id,
        runId: input.runId,
        action: input.action.name,
        target: input.action.target ?? input.action.uid ?? '',
        text: input.action.text ?? '',
        url: input.url,
        createdAt: new Date().toISOString(),
        status: 'pending',
        decidedBy: '',
        decidedAt: '',
      };
      return new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          settle(input.id, false, 'timeout', 'system');
        }, timeoutMs);
        slots.set(input.id, { approval, resolve, timer });
      });
    },
    decide(runId, approvalId, decision, actor) {
      const slot = slots.get(approvalId);
      if (!slot) return { ok: false, error: 'approval_not_found' };
      if (slot.approval.runId !== runId) return { ok: false, error: 'run_mismatch' };
      if (slot.approval.status !== 'pending') return { ok: false, error: 'already_decided' };
      return settle(approvalId, decision === 'approve', decision === 'approve' ? 'approved' : 'rejected', actor);
    },
    list() {
      return [...slots.values()].map((slot) => ({ ...slot.approval })).concat(decided.map((a) => ({ ...a })));
    },
    pending(runId) {
      return [...slots.values()]
        .map((slot) => ({ ...slot.approval }))
        .filter((a) => (runId ? a.runId === runId : true));
    },
    settleAll() {
      for (const id of [...slots.keys()]) settle(id, false, 'timeout', 'system');
    },
  };
}