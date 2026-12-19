/**
 * 对话记录路由：一段对话在服务端的增删查改，删除带级联。
 *
 * 工作空间取服务端判定的生效目录（rootFor），不信客户端传来的路径：
 * 记录挂在「这个账号此刻真正在哪个目录干活」下面，换浏览器也还是这一份。
 */
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import { scopedOrReject } from '../http/identity.ts';
import type { Scope } from '../http/identity.ts';
import type { Identity } from '../auth/service.ts';
import type { AuditStore } from '../audit/store.ts';
import type { ConversationRecord, ConversationStore } from '../conversation/store.ts';
import type { SessionStore } from '../session/store.ts';
import type { Runtime } from '../../../../agent-runtime/src/index.ts';

export interface ConversationDeps {
  conversations: ConversationStore;
  sessions: SessionStore;
  audit: AuditStore;
  runtimeFor: (identity: Identity | null) => Runtime;
  /** 当前身份实际落盘的工作区绝对路径 */
  rootFor: (identity: { userId?: string; guest?: boolean; trialId?: string } | null) => string;
}

/** 列表视图：不带正文，只给侧栏一行要用的字段（几十条对话全量正文会把首屏拖慢） */
function summaryOf(record: ConversationRecord) {
  const firstUser = record.turns.find((turn) => turn.role === 'user');
  return {
    id: record.id,
    agent: record.agent,
    platform: record.platform,
    title: record.title,
    workspacePath: record.workspacePath,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    turnCount: record.turns.length,
    taskIds: record.taskIds,
    preview: (firstUser?.content ?? '').slice(0, 120),
  };
}

function fullOf(record: ConversationRecord) {
  return { ...summaryOf(record), turns: record.turns };
}

/**
 * 取一条对话并核对归属与工作区：记录跟着目录走，
 * 别的目录里的记录按「不存在」处理（侧栏本来也列不出来，别让界面挂着它）。
 */
function ownedHere(deps: ConversationDeps, scope: Scope, id: string): ConversationRecord | null {
  const record = deps.conversations.get(id);
  if (!record || record.userId !== scope.ownerId) return null;
  if (record.workspacePath !== deps.rootFor(scope.identity)) return null;
  return record;
}

/** 删除一条并级联：任务事件帧/断点/会话前文一起清，删完不留可回放、可续跑的残留 */
function cascade(deps: ConversationDeps, identity: Identity | null, record: ConversationRecord): void {
  const runtime = deps.runtimeFor(identity);
  for (const taskId of record.taskIds) runtime.forget(taskId);
  deps.sessions.dropTasks(record.taskIds);
}

/** 每个任务已读到的事件帧序号：同一任务多轮追问时，本轮只收新帧，不把上一轮的正文混进来 */
const lastSeq = new Map<string, number>();

/**
 * 服务端自己记一轮答句：浏览器中途关掉、切走页签都不会让这段对话缺了回复。
 * 与前端各自写一次也没关系——appendTurn 按（角色 + 任务号）去重。
 */
function watchRound(deps: ConversationDeps, identity: Identity | null, conversationId: string, taskId: string, roundId: string): void {
  const runtime = deps.runtimeFor(identity);
  let answer = '';
  let done = false;
  // 用 holder 而不是局部变量：subscribe 会同步重放已有帧，回调可能在赋值完成前触发
  const handle: { stop?: () => void } = {};
  handle.stop = runtime.subscribe(taskId, (frame) => {
    lastSeq.set(taskId, frame.seq);
    const event = frame.event;
    if (event.type === 'token') answer += event.delta;
    if (event.type === 'task.completed') {
      deps.conversations.appendTurn(conversationId, { role: 'assistant', content: answer.trim() || event.summary, taskId, roundId });
      done = true;
      handle.stop?.();
    }
    if (event.type === 'task.failed') {
      // 失败轮次不入档：模型没给出答案，留着只会污染下一轮上下文
      done = true;
      handle.stop?.();
    }
  }, lastSeq.get(taskId) ?? 0);
  if (done) handle.stop?.();
}

export function registerConversationRoutes(router: Router, deps: ConversationDeps): void {
  router.get('/api/v1/conversations', ({ res, identity }) => {
    const scope = scopedOrReject(identity, res);
    if (!scope) return;
    const items = deps.conversations.list(scope.ownerId, deps.rootFor(identity)).map(summaryOf);
    sendJson(res, 200, { items, workspace: deps.rootFor(identity) });
  });

  router.post('/api/v1/conversations', async ({ req, res, identity }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const scope = scopedOrReject(identity, res, {
      role: asString(body.role) || null,
      ownerId: asString(body.userId) || asString(body.ownerId) || null,
    });
    if (!scope) return;
    const record = deps.conversations.create({
      userId: scope.ownerId,
      workspacePath: deps.rootFor(identity),
      agent: asString(body.agent, 'teaching'),
      platform: asString(body.platform, 'teaching'),
      title: asString(body.title),
    });
    deps.audit.record({
      actor: { id: scope.ownerId, role: scope.role, name: scope.identity.name },
      action: 'conversation.create',
      target: record.id,
      outcome: 'ok',
      detail: { agent: record.agent, workspace: record.workspacePath },
    });
    sendJson(res, 201, { conversation: fullOf(record) });
  });

  router.get('/api/v1/conversations/:id', ({ res, params, identity }) => {
    const scope = scopedOrReject(identity, res);
    if (!scope) return;
    // 别人的对话按「不存在」回：状态码不能用来探测他人数据是否存在
    const record = ownedHere(deps, scope, params.id ?? '');
    if (!record) {
      sendJson(res, 404, { error: 'not_found', message: '对话不存在' });
      return;
    }
    sendJson(res, 200, { conversation: fullOf(record) });
  });

  router.post('/api/v1/conversations/:id/turns', async ({ req, res, params, identity }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const scope = scopedOrReject(identity, res);
    if (!scope) return;
    const role = asString(body.role) === 'assistant' ? 'assistant' : 'user';
    const content = asString(body.content);
    if (!content.trim()) {
      sendJson(res, 400, { error: 'content_required', message: '缺少 content 字段' });
      return;
    }
    const existing = ownedHere(deps, scope, params.id ?? '');
    if (!existing) {
      sendJson(res, 404, { error: 'not_found', message: '对话不存在' });
      return;
    }
    const taskId = asString(body.taskId);
    const roundId = asString(body.roundId);
    const record = deps.conversations.appendTurn(existing.id, { role, content, taskId, roundId });
    // 用户这一轮落了档就挂上事件流：答句由服务端补，不依赖界面一直开着
    if (role === 'user' && taskId) watchRound(deps, identity, existing.id, taskId, roundId);
    sendJson(res, 200, { conversation: record ? summaryOf(record) : null });
  });

  router.patch('/api/v1/conversations/:id', async ({ req, res, params, identity }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch {
      body = {};
    }
    const scope = scopedOrReject(identity, res);
    if (!scope) return;
    const existing = ownedHere(deps, scope, params.id ?? '');
    if (!existing) {
      sendJson(res, 404, { error: 'not_found', message: '对话不存在' });
      return;
    }
    const record = deps.conversations.rename(existing.id, asString(body.title));
    sendJson(res, 200, { conversation: record ? fullOf(record) : null });
  });

  router.del('/api/v1/conversations/:id', ({ res, params, identity }) => {
    const scope = scopedOrReject(identity, res);
    if (!scope) return;
    const existing = ownedHere(deps, scope, params.id ?? '');
    if (!existing) {
      sendJson(res, 404, { error: 'not_found', message: '对话不存在' });
      return;
    }
    const record = deps.conversations.remove(existing.id);
    if (record) cascade(deps, identity, record);
    deps.audit.record({
      actor: { id: scope.ownerId, role: scope.role, name: scope.identity.name },
      action: 'conversation.delete',
      target: existing.id,
      outcome: 'ok',
      detail: { tasks: existing.taskIds.length, turns: existing.turns.length },
    });
    sendJson(res, 200, { ok: true, id: existing.id, purgedTasks: existing.taskIds });
  });

  /** 清空当前工作空间的对话：侧栏「清空本空间」用它，逐条走同一套级联 */
  router.del('/api/v1/conversations', ({ res, query, identity }) => {
    const scope = scopedOrReject(identity, res);
    if (!scope) return;
    const workspace = query.get('workspace') ? String(query.get('workspace')) : deps.rootFor(identity);
    // 只允许清自己当前生效的工作区：避免拿一个路径字符串清掉别的目录记录
    const target = workspace === deps.rootFor(identity) ? workspace : deps.rootFor(identity);
    const removed = deps.conversations.removeWorkspace(scope.ownerId, target);
    for (const record of removed) cascade(deps, identity, record);
    deps.audit.record({
      actor: { id: scope.ownerId, role: scope.role, name: scope.identity.name },
      action: 'conversation.clear',
      target,
      outcome: 'ok',
      detail: { count: removed.length },
    });
    sendJson(res, 200, { ok: true, removed: removed.map((r) => r.id) });
  });
}
