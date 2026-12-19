/** 运行时内部类型：只在这里定义一次，其他模块只引用不重定义 */
import type { ArtifactRef, Citation, Platform, ReasoningEffort, RiskLevel, SandboxMode, TaskMaterial, UserRole } from '../../../packages/sdk/src/index.ts';

export type StepKind = 'search' | 'reason' | 'draft' | 'render' | 'verify';

/** 计划步骤：只描述「要做什么、怎么算做完」，不携带任何预置工具指令——用哪个工具由模型当场决定 */
export interface RuntimePlanStep {
  id: string;
  title: string;
  acceptance: string;
  status: 'todo' | 'doing' | 'done' | 'blocked';
  kind: StepKind;
}

/**
 * 前文对话：由服务端会话持有，按轮次传入。
 * 只保留 user / assistant 两类——上一轮的 tool 消息在新一轮已无意义，带过去只会污染上下文。
 */
export interface PriorTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface TaskInput {
  platform: Platform;
  intent: string;
  prompt: string;
  kbBaseIds: string[];
  sandbox: SandboxMode;
  user: { id: string; name: string; role: UserRole; orgName?: string };
  courseName?: string;
  /** 同一段对话的前文：有值时模型看到的是原生多轮，而不是「把前文拼进本轮提示词」 */
  history?: PriorTurn[];
  /** 用户在「数据文件」里选中的表格文件（办公 Agent 据此定位源表，避免模型猜路径） */
  attachments?: string[];
  /** 用户在输入框里关联的资料（知识库文件、资料库文件/文件夹）：正文随任务带进来 */
  materials?: TaskMaterial[];
  /** 联网搜索：界面开关打开时把 WebSearch / WebFetch 直接放进本轮核心工具集，不用先 ToolSearch */
  webSearch?: boolean;
  planApprovalRequired?: boolean;
  maxSteps?: number;
  /** 多智能体协作：true 强制开团队，false 强制单智能体，未填时四步以上任务自动分派 */
  multiAgent?: boolean;
  /** 后台执行：提交后不占用当前视图，任务在服务端继续跑到终态 */
  background?: boolean;
  /** 模型推理强度（low / medium / high） */
  reasoningEffort?: ReasoningEffort;
  /**
   * 执行模式：auto 只问 L3 危险操作；semi 计划先确认 + L3 问；manual 每个非只读动作都问。
   * 不填默认 semi。L4 永久禁止、L3 人工确认是红线，任何模式都不能绕过。
   */
  execMode?: 'auto' | 'semi' | 'manual';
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
  /** 开局自动检索到的知识库证据：每步都带，产物引用与界面「依据」共用 */
  seedCitations?: Citation[];
  /** 用户自定义专家：分派团队时优先按平台匹配（结构同 memory/experts.ts 的 ExpertSpec） */
  customExperts?: Array<{ id: string; name: string; role: string; capability: 'fast.chat' | 'reasoning.long' | 'doc.office' | 'code.generation'; tools: string[]; platform: string }>;
  /** 由 ToolSearch 动态解锁的高级协议工具集合 */
  unlockedTools?: Set<string>;
  /** 同 (type,title) 产物的验真失败次数：达到上限后不再诱导模型无限自修 */
  revisionCounts: Map<string, number>;
  /** 内层工具调用执行器：REPL 等容器工具调别的工具时走这里（风险分级 + 审批），由内核执行路径注入 */
  innerToolRunner?: InnerToolRunner;
  /** 执行模式：决定哪些级别要人工确认（auto=仅 L3；semi=L3+计划；manual=非只读都问） */
  execMode: 'auto' | 'semi' | 'manual';
}

/** 内层工具调用的执行器形状：容器工具（REPL）经它调工具，绕不开 ApprovalGate */
export type InnerToolRunner = (name: string, args: Record<string, unknown>) => Promise<ToolResult>;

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
