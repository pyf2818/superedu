/**
 * 会话存储：让同一段对话能连续追问。
 *
 * 为什么要有它：`POST /tasks` 每次都是全新任务，模型看不到上一轮，
 * 于是「再讲简单点」「把它做成动画」这类追问只能靠前端把前文拼进提示词——
 * 那是权宜之计（浪费 token、上下文因果链断裂），真解法是服务端持有前文，
 * 按轮次作为原生消息链喂给模型。
 *
 * 游客会话只留在内存：会话随进程结束，但游客工作区里的产物与资料是持久保存的。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface SessionTurn {
  role: 'user' | 'assistant';
  content: string;
  taskId: string;
  at: number;
}

export interface SessionRecord {
  id: string;
  userId: string;
  platform: string;
  kbBaseIds: string[];
  sandbox: string;
  /** 游客会话只驻内存，不落盘 */
  guest: boolean;
  /** 本会话正在跑的任务：追问时接着它继续，而不是另起一个 */
  taskId: string;
  turns: SessionTurn[];
  createdAt: number;
  updatedAt: number;
}

/** 一段对话保留多少轮前文：再多既费 token，也会让模型把旧话题当当前问题 */
const MAX_TURNS = 12;
/** 单轮留存正文上限 */
const MAX_TURN_CHARS = 2000;

export class SessionStore {
  private records = new Map<string, SessionRecord>();
  private counter = 0;
  private readonly file: string;

  // 不用 TS 参数属性：Node 的类型擦除模式不支持它（ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX）
  constructor(file: string) {
    this.file = file;
    this.load();
  }

  private load(): void {
    if (!existsSync(this.file)) return;
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as { sessions?: SessionRecord[] };
      for (const item of raw.sessions ?? []) {
        this.records.set(item.id, item);
        this.counter += 1;
      }
    } catch {
      // 索引损坏时不阻塞服务：会话是可重建的临时状态，宁可丢也不能让整个 API 起不来
    }
  }

  private persist(): void {
    // 游客会话同样落盘：游客数据现在进正式库，对话历史也跟着留下来
    const sessions = [...this.records.values()];
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSync(this.file, JSON.stringify({ sessions }, null, 2), 'utf8');
    } catch {
      // 落盘失败不影响本次对话：内存里的会话照样能用
    }
  }

  create(input: { userId: string; platform: string; kbBaseIds: string[]; sandbox: string; guest: boolean }): SessionRecord {
    this.counter += 1;
    const now = Date.now();
    const record: SessionRecord = {
      id: 's-' + now.toString(36) + '-' + this.counter,
      userId: input.userId,
      platform: input.platform,
      kbBaseIds: input.kbBaseIds,
      sandbox: input.sandbox,
      guest: input.guest,
      taskId: '',
      turns: [],
      createdAt: now,
      updatedAt: now,
    };
    this.records.set(record.id, record);
    this.persist();
    return record;
  }

  get(id: string): SessionRecord | undefined {
    return this.records.get(id);
  }

  /** 追加一轮：正文超长截断，轮数超限丢最旧的 */
  appendTurn(id: string, turn: { role: 'user' | 'assistant'; content: string; taskId: string }): boolean {
    const record = this.records.get(id);
    if (!record) return false;
    // 助手那轮截尾：追问要接的是结论，开头反而是最早的铺垫；用户那轮截头：问题本身在开头
    const content = turn.role === 'assistant' ? turn.content.slice(-MAX_TURN_CHARS) : turn.content.slice(0, MAX_TURN_CHARS);
    record.turns.push({ ...turn, content, at: Date.now() });
    if (record.turns.length > MAX_TURNS) record.turns = record.turns.slice(-MAX_TURNS);
    record.updatedAt = Date.now();
    this.persist();
    return true;
  }

  /** 取前文：只给 user/assistant 两类，上一轮的 tool 消息不带 */
  historyOf(id: string): Array<{ role: 'user' | 'assistant'; content: string }> {
    const record = this.records.get(id);
    if (!record) return [];
    return record.turns.map((turn) => ({ role: turn.role, content: turn.content }));
  }

  /** 记下本会话正在跑的任务：下一次追问就接着它继续 */
  bindTask(id: string, taskId: string): void {
    const record = this.records.get(id);
    if (!record) return;
    record.taskId = taskId;
    record.updatedAt = Date.now();
    this.persist();
  }

  /** 按任务号清会话：对话记录删除时连带清掉服务端持有的前文，不留可追问的残留 */
  dropTasks(taskIds: string[]): number {
    const wanted = new Set(taskIds.filter(Boolean));
    if (!wanted.size) return 0;
    let dropped = 0;
    for (const [id, record] of [...this.records]) {
      if (wanted.has(record.taskId)) {
        this.records.delete(id);
        dropped += 1;
      }
    }
    if (dropped) this.persist();
    return dropped;
  }

  /** 丢弃某个用户的全部会话：游客登出时调用，避免对话内容在内存里滞留 */
  dropUser(userId: string): number {
    let dropped = 0;
    for (const [id, record] of [...this.records]) {
      if (record.userId === userId) {
        this.records.delete(id);
        dropped += 1;
      }
    }
    if (dropped) this.persist();
    return dropped;
  }
}
