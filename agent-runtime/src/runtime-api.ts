/** Runtime 对外契约：接口放在这里，index.ts 只留装配逻辑，避免单文件越写越胖 */
import type { ArtifactRef, Platform, TaskStatus } from '../../packages/sdk/src/index.ts';
import type { ApprovalDecision, ApprovalRequest, RuntimePlanStep, TaskInput } from './core/types.ts';
import type { Frame } from './core/events.ts';
import type { Capability as ModelCapability, ModelProvider, ProviderInfo } from './models/provider.ts';
import type { ModelState } from './models/router.ts';
import type { MemorySystem } from './memory/index.ts';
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
  get(taskId: string): TaskSnapshot | undefined;
  list(): TaskSnapshot[];
  cancel(taskId: string): boolean;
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
  workspaceRoot: string;
}