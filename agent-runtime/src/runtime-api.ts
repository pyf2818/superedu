/** Runtime 对外契约：接口放在这里，index.ts 只留装配逻辑，避免单文件越写越胖 */
import type { ArtifactRef, Platform, TaskStatus } from '../../packages/sdk/src/index.ts';
import type { ApprovalDecision, ApprovalRequest, RuntimePlanStep, TaskInput } from './core/types.ts';
import type { Frame } from './core/events.ts';
import type { Capability as ModelCapability, ModelProvider, ProviderInfo } from './models/provider.ts';
import type { ModelState } from './models/router.ts';
import type { MemorySystem } from './memory/index.ts';
import type { MemoryHub } from './memory/kernel.ts';
import type { Capability } from './tools/catalog.ts';

export interface RuntimeOptions {
  workspaceRoot: string;
  /** 内核状态（断点/事件落盘/项目记忆）存放目录；默认与 workspaceRoot 相同 */
  stateRoot?: string;
  providers?: ModelProvider[];
  env?: Record<string, string | undefined>;
}

export interface ToolInfo {
  name: string; description: string; risk: string; parameters: Record<string, unknown>;
  group?: string; label?: string; reason?: string; needsApproval?: boolean; producesArtifact?: boolean;
}

export interface TaskSnapshot {
  id: string;
  /** 任务归属：只有本人能读、能取消、能往里追加消息 */
  ownerId: string;
  platform: Platform;
  intent: string;
  prompt: string;
  status: TaskStatus;
  plan: RuntimePlanStep[];
  artifacts: ArtifactRef[];
  approval?: ApprovalRequest & { taskId: string };
  summary?: string;
  revisions: string[];
  model: string;
  updatedAt: number;
}

export interface Runtime {
  submit(input: TaskInput): { taskId: string };
  /**
   * 同一任务内继续追问：接着既有计划、历史与产物往下跑，同一条事件流（前端不用重连 SSE）。
   * 失败时返回原因：not_found（任务不存在）/ no_state（服务重启后状态没了）/ cancelled（已取消）
   */
  continue(taskId: string, prompt: string): { ok: boolean; error?: string };
  /**
   * 断点恢复：服务重启后从落盘检查点接着跑长任务。
   * 失败时返回原因：not_found（没有检查点）/ already_finished（已收尾）/ cancelled（已取消）
   */
  resume(taskId: string): { ok: boolean; error?: string };
  /** 可恢复的任务：服务重启后仍然挂着「没干完」的活 */
  resumable(): TaskSnapshot[];
  /**
   * 回填一道选择题的答案：模型在 AskUserQuestion 上挂起时，界面用它把任务放行。
   * 找不到对应问题（已超时/已作答）时返回 false。
   */
  answerQuestion(questionId: string, answer: string): boolean;
  get(taskId: string): TaskSnapshot | undefined;
  list(): TaskSnapshot[];
  cancel(taskId: string): boolean;
  /**
   * 彻底删除一个任务：内存快照、事件日志、断点文件、落盘帧全部抹掉，并置取消位停掉在跑的循环。
   * 与 cancel 的差别：cancel 只是停，记录还在（可回放/可恢复）；forget 是「这段对话没存在过」。
   */
  forget(taskId: string): boolean;
  approve(taskId: string, approvalId: string, decision: ApprovalDecision): boolean;
  subscribe(taskId: string, listener: (frame: Frame) => void, sinceSeq?: number): () => void;
  log(taskId: string): Frame[];
  tools(platform?: string): ToolInfo[];
  catalog(platform?: string): Capability[];
  catalogGroups(platform?: string): Array<{ group: string; label: string; items: Capability[] }>;
  /** 按能力位取当前生效的模型：路由与内核用的是同一个实例，避免两套配置各说各话；没有模型时返回 undefined */
  pickModel(capability: ModelCapability): ModelProvider | undefined;
  models(): ProviderInfo[];
  modelState(): ModelState;
  /** 用户级记忆系统：短期 + 长期 + 经验，与 memory.* 工具共用同一份数据 */
  memory(userId: string): MemorySystem;
  memoryHub: MemoryHub;
  workspaceRoot: string;
  /** 内核状态目录（断点/事件落盘/记忆）：默认与 workspaceRoot 相同；绑定外部目录时两者会不同 */
  stateRoot?: string;
}