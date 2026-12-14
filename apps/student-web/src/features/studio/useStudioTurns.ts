/**
 * Studio 多轮对话：同一个任务内连续追问。
 *
 * - 第一个问题创建任务并订阅事件流；之后的追问都走「追加消息」接口，
 *   服务端在**同一个任务**里继续跑（计划、历史、产物都连着），事件流从头到尾只有一条，不用重连；
 * - 前文由服务端会话持有，模型看到的是原生多轮消息链，不是拼进提示词的一段文字；
 * - 渲染按轮次切片：每轮只显示自己那部分正文与事件，不会把两轮混成一段。
 */
import { ref, shallowRef } from 'vue';
import type { TranscriptInput } from '@superedu/ui';
import { createSession, sendSessionMessage, type Platform } from '@superedu/sdk';
import { useAgentTask } from '../../app/useAgentTask.ts';

export interface StudioTurn {
  id: string;
  /** 用户原话：界面展示用 */
  prompt: string;
  /** 这一轮开始时累计正文的长度：用来把总正文切成一段轮 */
  startOutput: number;
  /** 这一轮开始时事件条数：用来把事件流切成一段轮 */
  startEvent: number;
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
  /** 已订阅的任务号：同一个任务不重复订阅，否则会收到两份事件 */
  const attachedId = ref('');
  const task = useAgentTask();
  let seq = 0;

  async function ask(input: StudioAskInput, text: string): Promise<void> {
    const prompt = text.trim();
    if (!prompt) return;
    // 先记下这一轮的起点：后面要把总正文与总事件按轮次切开
    const startOutput = task.state.output.length;
    const startEvent = task.state.events.length;
    seq += 1;
    turns.value = [...turns.value, { id: 'turn-' + seq, prompt, startOutput, startEvent }];
    // 立刻切回运行中：上一轮的 completed 会让输入区误以为可以再发
    task.markRunning();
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
      if (attachedId.value !== result.taskId) {
        task.attach(result.taskId, result.model);
        attachedId.value = result.taskId;
      }
    } catch (err) {
      task.fail('提交失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }

  function reset(): void {
    task.dispose();
    turns.value = [];
    // 新对话就是新会话：上一段的前文不能带过来
    sessionId.value = '';
    attachedId.value = '';
  }

  function dispose(): void {
    task.dispose();
  }

  /** 整个对话的投影：轮次切片交给共享的 transcript 渲染器 */
  function input(): TranscriptInput {
    const state = task.state;
    const list = turns.value;
    const slices = list.map((turn, index) => {
      const next = list[index + 1];
      const endOutput = next ? next.startOutput : state.output.length;
      const endEvent = next ? next.startEvent : state.events.length;
      return {
        prompt: turn.prompt,
        output: state.output.slice(turn.startOutput, endOutput),
        events: state.events.slice(turn.startEvent, endEvent),
      };
    });
    const hints = state.events.filter((event) => event.type === 'thinking.hint');
    const last = hints[hints.length - 1];
    return {
      prompt: '',
      output: state.output,
      summary: state.summary,
      events: state.events,
      plan: state.plan,
      artifacts: state.artifacts,
      citations: state.citations,
      status: state.status,
      error: state.error,
      busy: task.active.value,
      stage: last && last.type === 'thinking.hint' ? last.stage : '',
      turns: slices,
    };
  }

  return { turns, sessionId, task, ask, reset, dispose, input };
}
