/** 任务路由：提交 / 查询 / SSE 事件流 / 审批 / 取消 —— 与 SDK 事件协议一一对应 */
import type { Platform, SandboxMode } from '../../../../packages/sdk/src/index.ts';
import type { Runtime, TaskInput, TaskSnapshot } from '../../../../agent-runtime/src/index.ts';
import { detectIntent } from '../intent.ts';
import type { Router } from '../http/router.ts';
import type { Identity } from '../auth/service.ts';
import { asString, asStringArray, readBody, sendJson, sseComment, sseHead, sseSend } from '../http/respond.ts';
import { asMaterials } from './task-materials.ts';
import { scopedOrReject } from '../http/identity.ts';
import type { KnowledgeService } from '../kb/service.ts';
import type { AuditStore } from '../audit/store.ts';
import { buildReplay } from '../study/replay.ts';

/** 任务跑在哪个 Runtime：正式账号用主运行时/自选工作区，游客用固定游客工作区运行时 */
export type RuntimePicker = (identity: Identity | null) => Runtime;

/**
 * 任务归属：任务里有用户提示词与产物清单，不是公开数据。
 * 别人的任务一律按「不存在」回——既不给读，也不给取消、更不能往里追加消息。
 */
export function ownTask(runtime: Runtime, taskId: string, ownerId: string): TaskSnapshot | undefined {
  const snapshot = runtime.get(taskId);
  if (!snapshot) return undefined;
  if (snapshot.ownerId && snapshot.ownerId !== ownerId) return undefined;
  return snapshot;
}

function asPlatform(value: string): Platform {
  return value === 'office' || value === 'competition' || value === 'study' ? value : 'teaching';
}

function asSandbox(value: string): SandboxMode {
  if (value === 'read-only' || value === 'full-access') return value;
  return 'workspace-write';
}

export function registerTaskRoutes(router: Router, runtimeFor: RuntimePicker, kb: KnowledgeService, audit: AuditStore): void {
  router.get('/api/v1/tasks', ({ res, query, identity }) => {
    // 只列本人任务
    const owner = identity?.userId ?? '';
    const items = runtimeFor(identity).list().filter((item) => !item.ownerId || item.ownerId === owner);
    const status = query.get('status') ?? '';
    const filtered = status ? items.filter((item) => item.status === status) : items;
    // running 是「后台还在跑」的计数：界面据此显示后台任务徽标，而不是自己算状态
    const background = items.filter((item) => item.status === 'running' || item.status === 'created' || item.status === 'awaiting_approval').length;
    sendJson(res, 200, { items: filtered.slice(0, 50), background, trial: Boolean(identity?.guest) });
  });

  // 任务回放：帧来自落盘日志，服务重启后仍可回放（读不到时如实说明来源）
  router.get('/api/v1/tasks/:id/replay', ({ res, params, identity }) => {
    const runtime = runtimeFor(identity);
    const taskId = params.id ?? '';
    if (!ownTask(runtime, taskId, identity?.userId ?? '')) {
      sendJson(res, 404, { error: 'not_found', message: '任务不存在' });
      return;
    }
    // 帧落在内核状态目录（stateRoot），不是用户工作区：绑定外部目录时 workspaceRoot 指错了地方，
    // 结果就是「任务明明在跑、回放却说没帧」
    const replay = buildReplay(runtime.stateRoot ?? runtime.workspaceRoot, taskId, runtime.log(taskId));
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
    const runtime = runtimeFor(identity);
    // 模型没就绪就不接任务：宁可当场说清楚，也不跑一条注定靠编的链路
    const modelState = runtime.modelState();
    if (!modelState.ready) {
      sendJson(res, 409, {
        error: 'model_required',
        message: '当前没有可用模型，任务未受理',
        hint: modelState.hint,
        model: modelState.label,
      });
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
      // 执行模式白名单：auto/manual 收下，其余一律 semi（默认=计划先确认+L3 问）
      execMode: body.execMode === 'auto' || body.execMode === 'manual' ? body.execMode : 'semi',
      maxSteps: typeof body.maxSteps === 'number' && Number.isFinite(body.maxSteps)
        ? Math.min(200, Math.max(1, Math.trunc(body.maxSteps)))
        : undefined,
      multiAgent: typeof body.multiAgent === 'boolean' ? body.multiAgent : undefined,
      // 联网搜索：界面开关直传，服务端只认布尔，缺省关
      webSearch: body.webSearch === true,
      reasoningEffort: body.reasoningEffort === 'low' || body.reasoningEffort === 'high' ? body.reasoningEffort : 'medium',
      // 后台执行常开：任务提交即在服务端跑到终态，不提供"前台/后台"开关
      background: true,
      // 表格类任务的文件来源由用户在前端选定，服务端只做存在性过滤，不让模型猜路径
      attachments: asStringArray(body.attachments).filter((f) => /^[A-Za-z0-9_\u4e00-\u9fa5.-]+\.(csv|tsv)$/i.test(f)),
      // 用户关联的资料（知识库文件、资料库文件/文件夹）：正文随任务带进来，服务端按上限截断
      materials: asMaterials(body.materials),
    };
    const { taskId } = runtime.submit(input);
    audit.record({
      actor: { id: input.user.id, role, name: input.user.name },
      action: 'task.submit',
      target: taskId,
      outcome: 'ok',
      detail: {
        platform, intent: input.intent, kbBaseIds, sandbox, attachments: input.attachments ?? [],
        // 审计只记资料名与份数，不落正文
        materials: (input.materials ?? []).map((m) => m.name),
        multiAgent: input.multiAgent, execMode: input.execMode ?? 'semi', background: true, webSearch: input.webSearch === true,
        ...(scope.identity.guest ? { trial: true, trialId: scope.identity.trialId } : {}),
      },
    });
    sendJson(res, 202, {
      taskId,
      platform,
      intent: input.intent,
      model: runtime.modelState().label,
      stream: '/api/v1/tasks/' + taskId + '/stream',
      background: true,
    });
  });

  router.get('/api/v1/tasks/:id', ({ res, params, identity }) => {
    const runtime = runtimeFor(identity);
    const taskId = params.id ?? '';
    const snapshot: TaskSnapshot | undefined = ownTask(runtime, taskId, identity?.userId ?? '');
    if (!snapshot) {
      sendJson(res, 404, { error: 'not_found' });
      return;
    }
    // 已产出的最后一帧序号：打开记录后追问从这里续流，不把上一轮的帧重放一遍
    sendJson(res, 200, { ...snapshot, lastSeq: runtime.log(taskId).at(-1)?.seq ?? 0 });
  });

  router.get('/api/v1/tasks/:id/stream', ({ req, res, params, query, identity }) => {
    const taskId = params.id ?? '';
    const runtime = runtimeFor(identity);
    if (!ownTask(runtime, taskId, identity?.userId ?? '')) {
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
    let queue: Array<{ seq: number; event: unknown }> = [];
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    const flush = (): void => {
      if (flushTimer !== undefined) { clearTimeout(flushTimer); flushTimer = undefined; }
      const chunk = queue;
      queue = [];
      for (const item of chunk) sseSend(res, item.seq, item.event);
    };
    const close = (): void => {
      if (closed) return;
      closed = true;
      flush();
      if (conn.timer) clearInterval(conn.timer);
      if (conn.unsubscribe) conn.unsubscribe();
      res.end();
    };
    // 帧攒批 40ms 合并写出：token 流逐帧直写放大写调用；终帧立即刷出保完成时序
    conn.unsubscribe = runtime.subscribe(taskId, (frame) => {
      if (closed) return;
      queue.push({ seq: frame.seq, event: frame.event });
      if (frame.event.type === 'task.completed' || frame.event.type === 'task.failed') {
        flush();
        setTimeout(close, 60);
        return;
      }
      if (flushTimer === undefined) flushTimer = setTimeout(flush, 40);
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
    // 别人的任务不给出「审批不存在」以外的信息：直接 404
    if (!ownTask(runtimeFor(identity), params.id ?? '', identity?.userId ?? '')) {
      sendJson(res, 404, { error: 'not_found', message: '任务不存在' });
      return;
    }
    const ok = runtimeFor(identity).approve(params.id ?? '', params.approvalId ?? '', decision);
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'anonymous', name: identity?.name ?? '' },
      action: 'task.approval',
      target: (params.id ?? '') + '#' + (params.approvalId ?? ''),
      outcome: ok ? 'ok' : 'denied',
      detail: { decision },
    });
    sendJson(res, ok ? 200 : 404, { ok, decision });
  });

}
