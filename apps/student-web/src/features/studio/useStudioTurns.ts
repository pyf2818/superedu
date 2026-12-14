/**
 * Studio 多轮对话：每一轮是一个独立任务，界面把多轮按顺序摊在同一条流里。
 *
 * 为什么要前端拼上下文：后端 `POST /tasks` 每次都是新任务，没有会话接口，
 * 所以「再讲简单点」「把它做成动画」这类追问，模型自己看不到上一轮。
 * 这里在提交前把最近几轮的结论拼进本轮提示词，让连续追问真的接得上。
 *
 * 这是过渡方案，不是终态：pi 内核已有 `runAgentLoopContinue`（从现有会话继续），
 * 但没有暴露成 HTTP 路由。接上之后这里应当退化成「只发本轮原话」。
 */
import { shallowRef } from 'vue';
import type { TranscriptInput } from '@superedu/ui';
import { useAgentTask } from '../../app/useAgentTask.ts';
import type { SubmitInput } from '../../app/api-client.ts';

export interface StudioTurn {
  id: string;
  /** 用户原话：界面展示用，不带拼接的前文 */
  prompt: string;
  task: ReturnType<typeof useAgentTask>;
}

/** 只带最近两轮：再多既费 token，也容易让模型把旧话题当成当前问题 */
const MAX_CONTEXT_TURNS = 2;
/** 单轮结论截断长度：够模型接上下文，又不至于把窗口占满 */
const MAX_CONTEXT_CHARS = 400;
const TERMINAL = new Set(['completed', 'failed', 'cancelled']);

export function useStudioTurns() {
  const turns = shallowRef<StudioTurn[]>([]);
  let seq = 0;

  function answerOf(turn: StudioTurn): string {
    const state = turn.task.state;
    return (state.summary || state.output || '').trim();
  }

  /** 本轮真正发出去的提示词：带上前文结论，模型才知道「再讲简单点」指的是什么 */
  function compose(text: string): string {
    const prev = turns.value.filter((turn) => TERMINAL.has(turn.task.state.status)).slice(-MAX_CONTEXT_TURNS);
    if (!prev.length) return text;
    const context = prev
      .map((turn, index) => {
        const answer = answerOf(turn).slice(0, MAX_CONTEXT_CHARS) || '（上一轮没有给出结论）';
        return `第 ${index + 1} 轮我问：${turn.prompt}\n助手答：${answer}`;
      })
      .join('\n\n');
    return `【前文，供你衔接，不要重复回答】\n${context}\n\n【本轮问题】\n${text}`;
  }

  function ask(input: Omit<SubmitInput, 'prompt'>, text: string): void {
    const prompt = text.trim();
    if (!prompt) return;
    // 先按现有轮次拼好上下文，再把新轮次挂上去：顺序反了会把本轮自己当成前文
    const sent = compose(prompt);
    const task = useAgentTask();
    seq += 1;
    turns.value = [...turns.value, { id: 'turn-' + seq, prompt, task }];
    void task.start({ ...input, prompt: sent });
  }

  function reset(): void {
    turns.value.forEach((turn) => turn.task.dispose());
    turns.value = [];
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

  return { turns, ask, reset, dispose, inputOf };
}
