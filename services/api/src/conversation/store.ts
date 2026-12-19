/**
 * 对话记录（服务端唯一真相）：一段对话 = 一条 Conversation，挂在「谁 + 哪个工作空间」下。
 *
 * 为什么要把它从浏览器 localStorage 搬到服务端：
 *  - 记录属于工作空间，不属于某个浏览器。换浏览器、清缓存、桌面端与网页端都不该让它消失；
 *  - 删除必须能级联到任务事件帧与断点，前端本地删一份是删不干净的；
 *  - 多窗口/多端要看到同一份列表，而不是各自 last-write-wins。
 *
 * 正文不截断（截断的是喂给模型的上下文预算，那是另一回事）：这是用户的工作记录，不是缓存。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface ConversationTurn {
  role: 'user' | 'assistant';
  content: string;
  taskId: string;
  /** 本轮标识：同一任务里连续追问时每轮独立入档（续跑不改任务号，只按任务号去重会把追问吞掉） */
  roundId?: string;
  at: number;
}

export interface ConversationRecord {
  id: string;
  userId: string;
  /** 服务端判定的生效工作区绝对路径：记录跟着目录走，不跟浏览器走 */
  workspacePath: string;
  /** 界面路由（teaching / office / competition / study），回到对应 Agent 才接得上 */
  agent: string;
  platform: string;
  title: string;
  /** 这段对话跑过的任务：删除时要按这个清单抹掉事件帧与断点 */
  taskIds: string[];
  turns: ConversationTurn[];
  createdAt: number;
  updatedAt: number;
}

export interface ConversationInput {
  userId: string;
  workspacePath: string;
  agent: string;
  platform: string;
  title?: string;
}

/** 单条对话最多留多少轮：再多文件会涨到读不动，界面也翻不动 */
const MAX_TURNS = 200;
/** 单轮正文上限：课件类长输出会到几万字，给足但不放开到无限 */
const MAX_TURN_CHARS = 200_000;
/** 一个工作空间最多留多少条对话：超出丢最旧的（列表只展示最近这段） */
const MAX_PER_WORKSPACE = 200;

export class ConversationStore {
  private records = new Map<string, ConversationRecord>();
  private counter = 0;
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
    this.load();
  }

  private load(): void {
    if (!existsSync(this.file)) return;
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as { items?: ConversationRecord[] };
      for (const item of raw.items ?? []) {
        if (!item?.id || !item.userId) continue;
        this.records.set(item.id, { ...item, taskIds: item.taskIds ?? [], turns: item.turns ?? [] });
        this.counter += 1;
      }
    } catch {
      // 索引坏了不阻塞服务：读不出来就按空列表走，绝不拿半截数据当真相
    }
  }

  private persist(): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSync(this.file, JSON.stringify({ items: [...this.records.values()] }, null, 2), 'utf8');
    } catch {
      // 落盘失败时内存态仍可用：下一次写会带上这条，不因磁盘异常把请求带崩
    }
  }

  create(input: ConversationInput): ConversationRecord {
    this.counter += 1;
    const now = Date.now();
    const record: ConversationRecord = {
      id: 'c-' + now.toString(36) + '-' + this.counter,
      userId: input.userId,
      workspacePath: input.workspacePath,
      agent: input.agent,
      platform: input.platform,
      title: (input.title ?? '').trim(),
      taskIds: [],
      turns: [],
      createdAt: now,
      updatedAt: now,
    };
    this.records.set(record.id, record);
    this.trimWorkspace(record.userId, record.workspacePath);
    this.persist();
    return record;
  }

  /** 超出上限就丢最旧的：只丢本用户本空间的，不跨空间误删 */
  private trimWorkspace(userId: string, workspacePath: string): void {
    const mine = [...this.records.values()]
      .filter((r) => r.userId === userId && r.workspacePath === workspacePath)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    for (const stale of mine.slice(MAX_PER_WORKSPACE)) this.records.delete(stale.id);
  }

  get(id: string): ConversationRecord | undefined {
    return this.records.get(id);
  }

  /** 某人在某空间下的对话，最近的排前面；不传 workspacePath 就是这个人全部 */
  list(userId: string, workspacePath?: string): ConversationRecord[] {
    return [...this.records.values()]
      .filter((r) => r.userId === userId && (!workspacePath || r.workspacePath === workspacePath))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** 追加一轮：首轮用户正文顺带定标题，任务号去重收集 */
  appendTurn(id: string, turn: { role: 'user' | 'assistant'; content: string; taskId?: string; roundId?: string }): ConversationRecord | undefined {
    const record = this.records.get(id);
    if (!record) return undefined;
    const content = turn.content.slice(0, MAX_TURN_CHARS);
    const taskId = turn.taskId ?? '';
    const roundId = turn.roundId ?? '';
    // 同一轮的同角色只记一次：前端与服务端都会写答句（谁先收到算谁），去重后不会重复入档。
    // 有轮次标识按轮次去重——续跑沿用旧任务号，按任务号去重会把第二轮的问答吞掉；
    // 没有轮次标识（旧客户端/脚本）退回按任务号去重，保持旧口径。
    const dup = roundId
      ? record.turns.some((item) => item.role === turn.role && item.roundId === roundId)
      : Boolean(taskId) && record.turns.some((item) => item.role === turn.role && item.taskId === taskId);
    if (dup) return record;
    record.turns.push({ role: turn.role, content, taskId, at: Date.now(), ...(roundId ? { roundId } : {}) });
    if (record.turns.length > MAX_TURNS) record.turns = record.turns.slice(-MAX_TURNS);
    if (turn.taskId && !record.taskIds.includes(turn.taskId)) record.taskIds.push(turn.taskId);
    if (turn.role === 'user' && !record.title) record.title = titleOf(content);
    record.updatedAt = Date.now();
    this.persist();
    return record;
  }

  rename(id: string, title: string): ConversationRecord | undefined {
    const record = this.records.get(id);
    if (!record) return undefined;
    record.title = titleOf(title);
    record.updatedAt = Date.now();
    this.persist();
    return record;
  }

  /** 删除一条，返回被删的记录（含 taskIds，供上层级联清理）；没有就返回 undefined */
  remove(id: string): ConversationRecord | undefined {
    const record = this.records.get(id);
    if (!record) return undefined;
    this.records.delete(id);
    this.persist();
    return record;
  }

  /** 清空某空间的对话，返回被删记录（供逐个级联） */
  removeWorkspace(userId: string, workspacePath: string): ConversationRecord[] {
    const removed = this.list(userId, workspacePath);
    if (!removed.length) return [];
    for (const record of removed) this.records.delete(record.id);
    this.persist();
    return removed;
  }
}

/** 标题取首行前 40 字：列表一行放得下，完整正文仍在 turns 里 */
export function titleOf(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 40 ? line.slice(0, 40) + '…' : line;
}
