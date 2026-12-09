/** 任务路由：提交 / 查询 / SSE 事件流 / 审批 / 取消 —— 与 SDK 事件协议一一对应 */
import type { Platform, SandboxMode } from '../../../../packages/sdk/src/index.ts';
import type { Runtime, TaskInput, TaskSnapshot } from '../../../../agent-runtime/src/index.ts';
import { detectIntent } from '../intent.ts';
import type { Router } from '../http/router.ts';
import { asString, asStringArray, readBody, sendJson, sseComment, sseHead, sseSend } from '../http/respond.ts';
import { scopedOrReject } from '../http/identity.ts';
import type { KnowledgeService } from '../kb/service.ts';
import type { AuditStore } from '../audit/store.ts';
import { buildReplay } from '../study/replay.ts';

function asPlatform(value: string): Platform {
  return value === 'office' || value === 'competition' || value === 'study' ? value : 'teaching';
}

function asSandbox(value: string): SandboxMode {
  if (value === 'read-only' || value === 'full-access') return value;
  return 'workspace-write';
}

export function registerTaskRoutes(router: Router, runtime: Runtime, kb: KnowledgeService, audit: AuditStore): void {
  router.get('/api/v1/tasks', ({ res }) => {
    sendJson(res, 200, { items: runtime.list().slice(0, 50) });
  });

  // 任务回放：帧来自落盘日志，服务重启后仍可回放（读不到时如实说明来源）
  router.get('/api/v1/tasks/:id/replay', ({ res, params }) => {
    const taskId = params.id ?? '';
    if (!runtime.get(taskId)) {
      sendJson(res, 404, { error: 'not_found', message: '任务不存在' });
      return;
    }
    const replay = buildReplay(runtime.workspaceRoot, taskId, runtime.log(taskId));
    sendJson(res, 200, { taskId, ...replay });
  });

  router.post('/api/v1/tasks', async ({ req, res, identity }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const prompt = asString(body.prompt).trim();
    if (!prompt) {
      sendJson(res, 400, { error: 'prompt_required', message: '缺少 prompt 字段' });
      return;
    }
    const platform = asPlatform(asString(body.platform, 'teaching'));
    // 身份只认会话：body 里的 role/userId/ownerId 仅作一致性校验，不一致直接 403
    const scope = scopedOrReject(identity, res, {
      role: asString(body.role) || null,
      ownerId: asString(body.userId) || asString(body.ownerId) || null,
    });
    if (!scope) return;
    const role = scope.role;
    const sandbox = asSandbox(asString(body.sandbox, 'workspace-write'));
    const ownerId = scope.ownerId;
    // 权限在提交时即收口：请求的库与可见库求交；未指定则用全部可见库（空列表在检索侧一律拒绝）
    const visible = kb.visibleBases(role, ownerId).map((b) => b.id);
    const requested = asStringArray(body.kbBaseIds);
    const kbBaseIds = requested.length ? requested.filter((id) => visible.includes(id)) : visible;
    const input: TaskInput = {
      platform,
      intent: asString(body.intent) || detectIntent(platform, prompt),
      prompt,
      kbBaseIds,
      sandbox,
      user: {
        id: ownerId,
        name: scope.identity.name,
        role,
        orgName: scope.identity.orgName,
      },
      planApprovalRequired: body.planApprovalRequired === true,
      maxSteps: typeof body.maxSteps === 'number' ? body.maxSteps : undefined,
      // 表格类任务的文件来源由用户在前端选定，服务端只做存在性过滤，不让模型猜路径
      attachments: asStringArray(body.attachments).filter((f) => /^[\w\u4e00-\u9fa5.-]+\.(csv|tsv)$/i.test(f)),
    };
    const { taskId } = runtime.submit(input);
    audit.record({
      actor: { id: input.user.id, role, name: input.user.name },
      action: 'task.submit',
      target: taskId,
      outcome: 'ok',
      detail: { platform, intent: input.intent, kbBaseIds, sandbox, attachments: input.attachments ?? [] },
    });
    sendJson(res, 202, {
      taskId,
      platform,
      intent: input.intent,
      model: runtime.modelLabel(),
      stream: '/api/v1/tasks/' + taskId + '/stream',
    });
  });

  router.get('/api/v1/tasks/:id', ({ res, params }) => {
    const snapshot: TaskSnapshot | undefined = runtime.get(params.id ?? '');
    if (!snapshot) {
      sendJson(res, 404, { error: 'not_found' });
      return;
    }
    sendJson(res, 200, snapshot);
  });

  router.get('/api/v1/tasks/:id/stream', ({ req, res, params, query }) => {
    const taskId = params.id ?? '';
    if (!runtime.get(taskId)) {
      sendJson(res, 404, { error: 'not_found' });
      return;
    }
    const header = req.headers['last-event-id'];
    const raw = Array.isArray(header) ? header[0] : header;
    const since = Number(raw ?? query.get('since') ?? 0) || 0;
    sseHead(res);
    sseComment(res, 'connected');
    let closed = false;
    const conn = {
      unsubscribe: undefined as (() => void) | undefined,
      timer: undefined as ReturnType<typeof setInterval> | undefined,
    };
    const close = (): void => {
      if (closed) return;
      closed = true;
      if (conn.timer) clearInterval(conn.timer);
      if (conn.unsubscribe) conn.unsubscribe();
      res.end();
    };
    conn.unsubscribe = runtime.subscribe(taskId, (frame) => {
      sseSend(res, frame.seq, frame.event);
      if (frame.event.type === 'task.completed' || frame.event.type === 'task.failed') {
        setTimeout(close, 60);
      }
    }, since);
    conn.timer = setInterval(() => { if (!closed) sseComment(res, 'ping'); }, 15000);
    req.on('close', () => {
      close();
    });
  });

  router.post('/api/v1/tasks/:id/approvals/:approvalId', async ({ req, res, params, identity }) => {
    let body: Record<string, unknown> = {};
    try {
      body = await readBody(req);
    } catch {
      body = {};
    }
    const decision = asString(body.decision, 'approve');
    if (decision !== 'approve' && decision !== 'approve_session' && decision !== 'reject' && decision !== 'read_only') {
      sendJson(res, 400, { error: 'bad_decision' });
      return;
    }
    const ok = runtime.approve(params.id ?? '', params.approvalId ?? '', decision);
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'anonymous', name: identity?.name ?? '' },
      action: 'task.approval',
      target: (params.id ?? '') + '#' + (params.approvalId ?? ''),
      outcome: ok ? 'ok' : 'denied',
      detail: { decision },
    });
    sendJson(res, ok ? 200 : 404, { ok, decision });
  });

  router.post('/api/v1/tasks/:id/cancel', ({ res, params, identity }) => {
    const ok = runtime.cancel(params.id ?? '');
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'anonymous', name: identity?.name ?? '' },
      action: 'task.cancel',
      target: params.id ?? '',
      outcome: ok ? 'ok' : 'error',
    });
    sendJson(res, ok ? 200 : 404, { ok });
  });
}
