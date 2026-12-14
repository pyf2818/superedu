/**
 * 会话路由：让同一段对话能连续追问。
 *
 * 与 `POST /tasks` 的差别只有一处，但很关键：这里会把会话已有的前文作为
 * `TaskInput.history` 传给内核，模型看到的是原生多轮消息链，
 * 而不是「把前文拼进本轮提示词」那种权宜做法。
 */
import type { Platform, SandboxMode } from '../../../../packages/sdk/src/index.ts';
import type { TaskInput } from '../../../../agent-runtime/src/index.ts';
import { detectIntent } from '../intent.ts';
import type { Router } from '../http/router.ts';
import { scopedOrReject } from '../http/identity.ts';
import { asString, asStringArray, readBody, sendJson } from '../http/respond.ts';
import type { KnowledgeService } from '../kb/service.ts';
import type { AuditStore } from '../audit/store.ts';
import type { SessionStore } from '../session/store.ts';
import type { RuntimePicker } from './tasks.ts';

function asPlatform(value: string): Platform {
  return value === 'office' || value === 'competition' || value === 'study' ? value : 'teaching';
}

function asSandbox(value: string): SandboxMode {
  return value === 'read-only' || value === 'full-access' ? value : 'workspace-write';
}

/** 会话视图：不给前端内部字段，只给要渲染的 */
function viewOf(record: { id: string; platform: string; kbBaseIds: string[]; sandbox: string; turns: unknown[]; createdAt: number; updatedAt: number }) {
  return {
    id: record.id,
    platform: record.platform,
    kbBaseIds: record.kbBaseIds,
    sandbox: record.sandbox,
    turns: record.turns,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function registerSessionRoutes(
  router: Router,
  runtimeFor: RuntimePicker,
  kb: KnowledgeService,
  audit: AuditStore,
  sessions: SessionStore,
): void {
  router.post('/api/v1/sessions', async ({ req, res, identity }) => {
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
    const platform = asPlatform(asString(body.platform, 'teaching'));
    const role = scope.role;
    // 权限与任务提交同口径：请求的库与可见库求交，不指定则用全部可见库
    const visible = kb.visibleBases(role, scope.ownerId).map((b) => b.id);
    const requested = asStringArray(body.kbBaseIds);
    const kbBaseIds = requested.length ? requested.filter((id) => visible.includes(id)) : visible;
    const record = sessions.create({
      userId: scope.ownerId,
      platform,
      kbBaseIds,
      sandbox: asSandbox(asString(body.sandbox, 'workspace-write')),
      guest: Boolean(scope.identity.guest),
    });
    audit.record({
      actor: { id: scope.ownerId, role, name: scope.identity.name },
      action: 'session.create',
      target: record.id,
      outcome: 'ok',
      detail: { platform, kbBaseIds, turns: 0 },
    });
    sendJson(res, 201, { session: viewOf(record) });
  });

  router.get('/api/v1/sessions/:id', ({ res, params, identity }) => {
    const scope = scopedOrReject(identity, res);
    if (!scope) return;
    const record = sessions.get(params.id ?? '');
    // 别人的会话一律按「不存在」回：不能通过状态码探测别人的会话是否存在
    if (!record || record.userId !== scope.ownerId) {
      sendJson(res, 404, { error: 'not_found', message: '会话不存在' });
      return;
    }
    sendJson(res, 200, { session: viewOf(record) });
  });

  router.post('/api/v1/sessions/:id/messages', async ({ req, res, params, identity }) => {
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
    const record = sessions.get(params.id ?? '');
    if (!record || record.userId !== scope.ownerId) {
      sendJson(res, 404, { error: 'not_found', message: '会话不存在' });
      return;
    }
    const prompt = asString(body.prompt).trim();
    if (!prompt) {
      sendJson(res, 400, { error: 'prompt_required', message: '缺少 prompt 字段' });
      return;
    }
    const runtime = runtimeFor(identity);
    const modelState = runtime.modelState();
    if (!modelState.ready) {
      sendJson(res, 409, {
        error: 'model_required',
        message: '当前没有可用模型，消息未受理',
        hint: modelState.hint,
        model: modelState.label,
      });
      return;
    }
    const role = scope.role;
    const visible = kb.visibleBases(role, scope.ownerId).map((b) => b.id);
    const requested = asStringArray(body.kbBaseIds);
    const kbBaseIds = requested.length ? requested.filter((id) => visible.includes(id)) : record.kbBaseIds.filter((id) => visible.includes(id));
    const history = sessions.historyOf(record.id);
    const input: TaskInput = {
      platform: record.platform as Platform,
      intent: asString(body.intent) || detectIntent(record.platform as Platform, prompt),
      prompt,
      kbBaseIds,
      sandbox: record.sandbox as SandboxMode,
      user: { id: scope.ownerId, name: scope.identity.name, role, orgName: scope.identity.orgName },
      // 会话前文：模型据此续接，而不是靠提示词拼接
      history,
      reasoningEffort: body.reasoningEffort === 'low' || body.reasoningEffort === 'high' ? body.reasoningEffort : 'medium',
      background: true,
    };

    // 追问优先「接着同一个任务跑」：计划、历史与产物都连着，事件流也不用重连。
    // 状态没了（服务重启过）就退回另起一个任务，并把会话前文作为原生多轮带进去。
    let taskId = '';
    if (record.taskId) {
      const continued = runtime.continue(record.taskId, prompt);
      if (continued.ok) taskId = record.taskId;
    }
    if (!taskId) {
      const created = runtime.submit(input);
      taskId = created.taskId;
      sessions.bindTask(record.id, taskId);
    }
    sessions.appendTurn(record.id, { role: 'user', content: prompt, taskId });

    // 助手这一轮的回答由服务端从事件流里攒出来：前端看到的正文就是这里存进前文的内容。
    // since 从当前帧数开始：否则续跑时会重放上一轮的事件，把两轮正文混成一段。
    const since = runtime.log(taskId).length;
    let answer = '';
    let finished = false;
    // 用 holder 而不是局部 let 变量：subscribe 会同步重放已产生的帧，回调可能在赋值完成前就触发，
    // 直接引用那个变量会撞上 TDZ
    const handle: { stop?: () => void } = {};
    handle.stop = runtime.subscribe(taskId, (frame) => {
      const event = frame.event;
      if (event.type === 'token') answer += event.delta;
      if (event.type === 'task.completed') {
        const content = answer.trim();
        sessions.appendTurn(record.id, {
          role: 'assistant',
          content: content || event.summary,
          taskId,
        });
        finished = true;
        handle.stop?.();
      }
      if (event.type === 'task.failed') {
        // 失败轮次不进前文：模型没给出答案，带进下一轮只会污染上下文
        finished = true;
        handle.stop?.();
      }
    }, since);
    // 任务在订阅前就已收口时，重放里已经走完上面的收尾分支，这里补一次退订
    if (finished) handle.stop?.();

    audit.record({
      actor: { id: scope.ownerId, role, name: scope.identity.name },
      action: 'session.message',
      target: record.id,
      outcome: 'ok',
      detail: { taskId, platform: record.platform, turns: record.turns.length },
    });
    sendJson(res, 202, {
      taskId,
      sessionId: record.id,
      platform: record.platform,
      model: modelState.label,
      stream: '/api/v1/tasks/' + taskId + '/stream',
    });
  });
}
