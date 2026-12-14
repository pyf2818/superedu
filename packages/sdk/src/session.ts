/**
 * 会话客户端：一段对话能连续追问，前文由服务端持有。
 * 与直接 `POST /tasks` 的差别是：消息发到会话里，内核会拿到该会话的前文，
 * 模型看到的是原生多轮消息链。
 */
import { api } from './api.ts';

export interface SessionTurn {
  role: 'user' | 'assistant';
  content: string;
  taskId: string;
  at: number;
}

export interface SessionView {
  id: string;
  platform: string;
  kbBaseIds: string[];
  sandbox: string;
  turns: SessionTurn[];
  createdAt: number;
  updatedAt: number;
}

export interface SendMessageResult {
  taskId: string;
  sessionId: string;
  platform: string;
  model: string;
  /** 事件流地址：与任务同一条，前端照常订阅 */
  stream: string;
}

export function createSession(input: {
  platform: string;
  kbBaseIds?: string[];
  sandbox?: string;
}): Promise<{ session: SessionView }> {
  return api.post('/sessions', {
    platform: input.platform,
    kbBaseIds: input.kbBaseIds ?? [],
    sandbox: input.sandbox ?? 'workspace-write',
  });
}

export function fetchSession(sessionId: string): Promise<{ session: SessionView }> {
  return api.get('/sessions/' + encodeURIComponent(sessionId));
}

/** 往会话里发一句话：服务端会把前文带上，返回本轮任务号与事件流地址 */
export function sendSessionMessage(
  sessionId: string,
  body: { prompt: string; reasoningEffort?: 'low' | 'medium' | 'high' },
): Promise<SendMessageResult> {
  return api.post('/sessions/' + encodeURIComponent(sessionId) + '/messages', body);
}
