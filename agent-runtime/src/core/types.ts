/** 运行时内部类型：只在这里定义一次，其他模块只引用不重定义 */
import type { ArtifactRef, Citation, Platform, RiskLevel, SandboxMode, UserRole } from '../../../packages/sdk/src/index.ts';

export type StepKind = 'search' | 'reason' | 'draft' | 'render' | 'verify';

export interface StepHint {
  tool: string;
  args: Record<string, unknown>;
}

export interface RuntimePlanStep {
  id: string;
  title: string;
  acceptance: string;
  status: 'todo' | 'doing' | 'done' | 'blocked';
  kind: StepKind;
  hint?: StepHint;
}

export interface TaskInput {
  platform: Platform;
  intent: string;
  prompt: string;
  kbBaseIds: string[];
  sandbox: SandboxMode;
  user: { id: string; name: string; role: UserRole; orgName?: string };
  courseName?: string;
  /** 用户在「数据文件」里选中的表格文件（办公 Agent 据此定位源表，避免模型猜路径） */
  attachments?: string[];
  planApprovalRequired?: boolean;
  maxSteps?: number;
}

export interface ApprovalRequest {
  approvalId: string;
  level: RiskLevel;
  action: string;
  preview: string;
  options: Array<'approve' | 'approve_session' | 'reject' | 'read_only'>;
}

export type ApprovalDecision = 'approve' | 'approve_session' | 'reject' | 'read_only';

/** 工具执行所需的最小沙箱能力（结构化类型，避免 core 与 policy 相互 import） */
export interface SandboxLike {
  paths: WorkspacePaths;
  mode: SandboxMode;
  resolveWrite(rel: string): string;
  resolveRead(rel: string): string;
}

export interface ToolContext {
  taskId: string;
  workspace: WorkspacePaths;
  sandbox: SandboxLike;
  platform: Platform;
  user: TaskInput['user'];
  kbBaseIds: string[];
  sessionApprovals: Set<string>;
  /** 本步检索到的证据，供产物自动附引用 */
  lastCitations?: Citation[];
}

export interface ToolResult {
  ok: boolean;
  digest: string;
  data?: unknown;
  artifact?: ArtifactRef;
  citations?: Array<{ docId: string; docTitle: string; page?: number; snippet: string }>;
  error?: string;
}

export interface WorkspacePaths {
  root: string;
  artifacts: string;
  uploads: string;
  tasks: string;
  data: string;
}

export interface TaskMetrics {
  steps: number;
  toolCalls: number;
  tokens: number;
  startedAt: number;
  endedAt?: number;
}

export function stepId(index: number): string {
  return 's' + (index + 1);
}
