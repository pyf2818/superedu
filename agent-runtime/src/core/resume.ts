/**
 * 断点恢复：服务重启后，把落盘的检查点还原成可续跑的运行状态。
 *
 * 为什么需要：长任务（60 分钟级）经常跨进程重启；只落步数不够——
 * 产物清单、已产出文件与对话历史都得还原，否则恢复出来的任务等于从头再来。
 */
import type { ModelMessage } from '../models/provider.ts';
import type { ArtifactRef } from '../../../packages/sdk/src/index.ts';
import { FailureBreaker } from './compaction.ts';
import type { Checkpoint } from './checkpoint.ts';
import type { RunState } from './run-state.ts';
import type { LoopDeps } from './loop.ts';
import type { Sandbox } from '../policy/sandbox.ts';
import type { ToolContext } from './types.ts';

/** 从检查点重建运行状态：游标、产物、已产出文件与对话历史全部还原 */
export function rebuildRunState(deps: LoopDeps, checkpoint: Checkpoint, sandbox: Sandbox): RunState {
  const artifacts: ArtifactRef[] = checkpoint.artifacts ?? [];
  const produced = checkpoint.produced ?? [];
  const history: ModelMessage[] = checkpoint.history ?? [];
  const toolCtx: ToolContext = {
    taskId: deps.taskId,
    workspace: sandbox.paths,
    sandbox,
    platform: checkpoint.input.platform,
    user: checkpoint.input.user,
    kbBaseIds: checkpoint.input.kbBaseIds,
    execMode: checkpoint.input.execMode ?? 'semi',
    sessionApprovals: new Set<string>(),
    unlockedTools: new Set<string>(),
    revisionCounts: new Map<string, number>(),
  };
  return {
    input: checkpoint.input,
    steps: checkpoint.steps,
    parentHistory: history,
    artifacts,
    produced,
    toolCtx,
    sandbox,
    breaker: new FailureBreaker(3),
    team: [],
    tokens: 0,
    cursor: checkpoint.cursor ?? 0,
  };
}

/** 断点是否还有活可干：已经收口的任务不需要恢复 */
export function resumable(checkpoint: Checkpoint): boolean {
  if (checkpoint.status === 'completed' || checkpoint.status === 'failed') return false;
  return checkpoint.cursor < (checkpoint.steps?.length ?? 0);
}

/** 恢复前先校验产物文件还在不在：文件丢了就不能装作能继续 */
export function missingArtifacts(checkpoint: Checkpoint, exists: (path: string) => boolean): string[] {
  const out: string[] = [];
  for (const item of checkpoint.produced ?? []) {
    const path = item.path;
    if (!path) continue;
    if (!exists(path)) out.push(path);
  }
  return out;
}
