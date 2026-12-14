/**
 * Studio 多轮对话：每一轮是一次独立任务，但前文由服务端会话持有。
 *
 * 为什么不是「前端把前文拼进提示词」：拼进去的话，模型看到的是一段文字而不是真的对话，
 * 因果链是断的，而且每轮都要重发一遍前文。走会话接口后，服务端把已有的
 * user/assistant 轮次作为 `TaskInput.history` 交给内核，模型看到的是原生消息链。
 *
 * 事件流仍是任务级的：服务端先建任务、返回任务号，前端再订阅；
 * 事件总线按 seq 重放，晚挂一步不会漏事件。
 */
import { ref, shallowRef } from 'vue';
import type { TranscriptInput } from '@superedu/ui';
import { createSession, sendSessionMessage, type Platform } from '@superedu/sdk';
import { useAgentTask } from '../../app/useAgentTask.ts';

export interface StudioTurn {
  id: string;
  /** 用户原话：界面展示用 */
  prompt: string;
  task: ReturnType<typeof useAgentTask>;
}

export interface StudioAskInput {
  platform: Platform;
  kbBaseIds: string[];
  sandbox: 'read-only' | 'workspace-write';
  reasoningEffort?: 'low' | 'medium' | 'high';
}

export function useStudioTurns() {
  const turns = shallowRef<StudioTurn[]>([]);
  const sessionId = ref('');
  let seq = 0;

  async function ask(input: StudioAskInput, text: string): Promise<void> {
    const prompt = text.trim();
    if (!prompt) return;
    // 先把这一轮挂上去：用户的话要立刻出现在流里，提交失败也要有地方显示原因
    const task = useAgentTask();
    seq += 1;
    turns.value = [...turns.value, { id: 'turn-' + seq, prompt, task }];
    try {
      if (!sessionId.value) {
        const created = await createSession({
          platform: input.platform,
          kbBaseIds: input.kbBaseIds,
          sandbox: input.sandbox,
        });
        sessionId.value = created.session.id;
      }
      const result = await sendSessionMessage(sessionId.value, { prompt, reasoningEffort: input.reasoningEffort });
      task.attach(result.taskId, result.model);
    } catch (err) {
      task.fail('提交失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }

  function reset(): void {
    turns.value.forEach((turn) => turn.task.dispose());
    turns.value = [];
    // 新对话就是新会话：上一段的前文不能带过来
    sessionId.value = '';
  }

  function dispose(): void {
    turns.value.forEach((turn) => turn.task.dispose());
  }

  /** 单轮投影成对话流：与各 Agent 页用的是同一份 TranscriptInput，渲染口径不另起一套 */
  function inputOf(turn: StudioTurn): TranscriptInput {
    const state = turn.task.state;
    const hints = state.events.filter((event) => event.type === 'thinking.hint');
    const last = hints[hints.length - 1];
    return {
      prompt: turn.prompt,
      output: state.output,
      summary: state.summary,
      events: state.events,
      plan: state.plan,
      artifacts: state.artifacts,
      citations: state.citations,
      status: state.status,
      error: state.error,
      busy: turn.task.active.value,
      stage: last && last.type === 'thinking.hint' ? last.stage : '',
    };
  }

  return { turns, sessionId, ask, reset, dispose, inputOf };
}
