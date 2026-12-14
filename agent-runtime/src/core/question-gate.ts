/**
 * 问答闸门：模型用 AskUserQuestion 向用户提问时，任务在这里挂起，等界面回填答案。
 *
 * 与审批闸门同构：先登记等待者再发事件——界面可能同步作答，
 * 若先发后登记，同步调用的 answer() 会找不到等待者，ask() 永远不返回。
 *
 * 兜底超时：任何一端没接上问答界面时，任务不能一直挂着——
 * 超时后按「没有回答」继续，模型会自己说明假设。
 */
import type { AgentQuestion } from '../../../packages/sdk/src/index.ts';

/** 进来的题目形状（协议层 Question 没有 id，这里统一分配） */
export interface IncomingQuestion {
  question: string;
  header: string;
  options: Array<{ label: string; description?: string }>;
  multiSelect?: boolean;
}

export interface QuestionGate {
  /** 提问并等待答案：返回「问题 id → 答案」的映射 */
  ask(taskId: string, questions: IncomingQuestion[]): Promise<Record<string, string>>;
  /** 回填一道题的答案；该批全部答完才放行任务。返回所属任务号（找不到就是空串） */
  answer(questionId: string, answer: string): string;
  pendingOf(taskId: string): AgentQuestion[] | undefined;
}

/** 等待上限：超时按没答处理 */
const ANSWER_TIMEOUT_MS = 5 * 60_000;

interface Waiting {
  taskId: string;
  questions: AgentQuestion[];
  answers: Record<string, string>;
  resolve: (answers: Record<string, string>) => void;
  timer: ReturnType<typeof setTimeout>;
}

export function createQuestionGate(
  onAsk: (taskId: string, batchId: string, questions: AgentQuestion[]) => void,
): QuestionGate {
  const waiting = new Map<string, Waiting>();
  let seq = 0;

  function settle(batchId: string, item: Waiting, answers: Record<string, string>): void {
    clearTimeout(item.timer);
    waiting.delete(batchId);
    item.resolve(answers);
  }

  return {
    ask(taskId, incoming) {
      seq += 1;
      const batchId = 'q-' + seq;
      // 题号由闸门分配：协议层给的题目没有 id，前端要靠它回填答案
      const questions: AgentQuestion[] = incoming.map((q, index) => ({
        id: batchId + '-' + (index + 1),
        header: q.header,
        question: q.question,
        options: q.options ?? [],
        multiSelect: q.multiSelect === true,
      }));
      const answer = new Promise<Record<string, string>>((resolve) => {
        const item: Waiting = { taskId, questions, answers: {}, resolve, timer: setTimeout(() => {}, 0) };
        // 超时按「没答」放行：任务不能因为前端没接问答界面就一直挂着
        item.timer = setTimeout(() => settle(batchId, item, item.answers), ANSWER_TIMEOUT_MS);
        waiting.set(batchId, item);
      });
      onAsk(taskId, batchId, questions);
      return answer;
    },
    answer(questionId, answer) {
      for (const [batchId, item] of waiting) {
        const hit = item.questions.find((q) => q.id === questionId);
        if (!hit) continue;
        item.answers[hit.id] = answer;
        if (Object.keys(item.answers).length >= item.questions.length) settle(batchId, item, item.answers);
        return item.taskId;
      }
      return '';
    },
    pendingOf(taskId) {
      for (const item of waiting.values()) if (item.taskId === taskId) return item.questions;
      return undefined;
    },
  };
}
