/**
 * 对话记录客户端：一段对话在服务端的真实条目，以及它的删除（带级联）。
 * 侧栏列表、恢复对话、删除同步都走这里，不再各端自己拼 localStorage。
 */
import { api } from './api.ts';

export interface ConversationTurn {
  role: 'user' | 'assistant';
  content: string;
  taskId: string;
  /** 本轮标识：同一任务里连续追问时，每一轮是独立的一条（没有它就只能按任务号去重，追问会被吞） */
  roundId?: string;
  at: number;
}

export interface ConversationSummary {
  id: string;
  agent: string;
  platform: string;
  title: string;
  workspacePath: string;
  createdAt: number;
  updatedAt: number;
  turnCount: number;
  taskIds: string[];
  preview: string;
}

export interface ConversationView extends ConversationSummary {
  turns: ConversationTurn[];
}

export function listConversations(): Promise<{ items: ConversationSummary[]; workspace: string }> {
  return api.get('/conversations');
}

export function createConversation(input: { agent: string; platform: string; title?: string }): Promise<{ conversation: ConversationView }> {
  return api.post('/conversations', input);
}

export function fetchConversation(id: string): Promise<{ conversation: ConversationView }> {
  return api.get('/conversations/' + encodeURIComponent(id));
}

export function appendConversationTurn(
  id: string,
  turn: { role: 'user' | 'assistant'; content: string; taskId?: string; roundId?: string },
): Promise<{ conversation: ConversationSummary | null }> {
  return api.post('/conversations/' + encodeURIComponent(id) + '/turns', turn);
}

export function renameConversation(id: string, title: string): Promise<{ conversation: ConversationView | null }> {
  return api.patch('/conversations/' + encodeURIComponent(id), { title });
}

/** 删除一条：服务端会连带清掉这段对话跑过的任务帧、断点与会话前文 */
export function deleteConversation(id: string): Promise<{ ok: boolean; id: string; purgedTasks: string[] }> {
  return api.del('/conversations/' + encodeURIComponent(id));
}

/** 清空当前工作空间的对话 */
export function clearConversations(): Promise<{ ok: boolean; removed: string[] }> {
  return api.del('/conversations');
}
