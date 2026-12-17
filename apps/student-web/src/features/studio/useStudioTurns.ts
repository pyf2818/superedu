/**
 * Studio 多轮对话：同一个任务内连续追问。
 *
 * - 第一个问题创建任务并订阅事件流；之后的追问都走「追加消息」接口，
 *   服务端在**同一个任务**里继续跑（计划、历史、产物都连着），事件流从头到尾只有一条，不用重连；
 * - 前文由服务端会话持有，模型看到的是原生多轮消息链，不是拼进提示词的一段文字；
 * - 轮次、历史归档与刷新恢复统一由 useAgentTask 控制器托管，切页签或刷新都不丢对话。
 */
import { onScopeDispose, ref, watch } from 'vue';
import type { TranscriptInput } from '@superedu/ui';
import { NEW_CHAT_EVENT, requestNewChat } from '@superedu/ui';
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
  const sessionId = ref('');
  /** 已订阅的任务号：同一个任务不重复订阅，否则会收到两份事件 */
  const attachedId = ref('');
  const task = useAgentTask();
  /** 轮次由控制器持有：快照恢复与历史回放都落在同一份 turns 上 */
  const turns = task.turns;

  async function ask(input: StudioAskInput, text: string): Promise<boolean> {
    const prompt = text.trim();
    if (!prompt) return false;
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
      } else {
        // 同一任务里追问：上一轮终态时事件流已被客户端关闭，这里按已收帧序号重新挂上，不重放旧事件
        task.reconnect();
      }
      task.pushTurn(prompt);
      return true;
    } catch (err) {
      task.fail('提交失败：' + (err instanceof Error ? err.message : String(err)));
      return false;
    }
  }

  function reset(): void {
    task.newChat();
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
      turns: task.slices(),
    };
  }

  // 顶栏「新对话」：控制器清空状态后，这里同步清会话号，下一次提问重新建会话
  const onNewChat = (): void => {
    sessionId.value = '';
    attachedId.value = '';
  };
  window.addEventListener(NEW_CHAT_EVENT, onNewChat);
  // 只在当前 Studio 槽位响应，避免别页签触发误清
  const scopeDispose = (): void => { window.removeEventListener(NEW_CHAT_EVENT, onNewChat); };
  onScopeDispose(scopeDispose);
  // 控制器状态在页面卸载后仍活着：上下文失效时同步清掉会话号引用即可
  watch(() => task.state.status, (status) => { if (status === 'created') onNewChat(); });

  return { turns, sessionId, task, ask, reset, dispose, input, requestNewChat };
}
