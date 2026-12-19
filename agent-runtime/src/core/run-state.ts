/** 运行状态：一次任务的计划、对话历史、产物与工具上下文。存起来是为了「同一任务内继续追问」 */
import type { ArtifactRef } from '../../../packages/sdk/src/index.ts';
import type { ModelMessage } from '../models/provider.ts';
import { FailureBreaker } from './compaction.ts';
import type { Sandbox } from '../policy/sandbox.ts';
import type { RuntimePlanStep, TaskInput, ToolContext } from './types.ts';
import type { TeamAssignment } from './subagents.ts';
import type { LoopDeps } from './loop.ts';

export interface RunState {
  input: TaskInput;
  steps: RuntimePlanStep[];
  /** 对话历史（含前文）：模型看到的是原生多轮消息链 */
  parentHistory: ModelMessage[];
  artifacts: ArtifactRef[];
  produced: Array<{ artifact: ArtifactRef; path?: string }>;
  toolCtx: ToolContext;
  /** 沙箱：续跑时沿用同一份，路径边界与权限口径不变 */
  sandbox: Sandbox;
  breaker: FailureBreaker;
  team: TeamAssignment[];
  customExperts?: ToolContext['customExperts'];
  tokens: number;
  /** 计划已执行到第几步 */
  cursor: number;
}

/** 运行状态表：由每个 Runtime 各自持有一份，游客沙箱与正式运行时互不可见 */
export type RunStateStore = Map<string, RunState>;

export function newRunState(deps: LoopDeps, input: TaskInput, steps: RuntimePlanStep[]): RunState {
  return {
    input,
    steps,
    // 会话前文：有值就是「接着上一轮说」，模型看到的是原生多轮消息链，而不是被拼进提示词的一段文字
    parentHistory: (input.history ?? []).map((turn) => ({ role: turn.role, content: turn.content })),
    artifacts: [],
    produced: [],
    toolCtx: {
      taskId: deps.taskId,
      workspace: deps.sandbox.paths,
      sandbox: deps.sandbox,
      platform: input.platform,
      user: input.user,
      kbBaseIds: input.kbBaseIds,
      execMode: input.execMode ?? 'semi',
      sessionApprovals: new Set<string>(),
      unlockedTools: new Set<string>(),
      revisionCounts: new Map<string, number>(),
    },
    customExperts: deps.experts ?? [],
    breaker: new FailureBreaker(3),
    team: [],
    tokens: 0,
    cursor: 0,
    sandbox: deps.sandbox,
  };
}
