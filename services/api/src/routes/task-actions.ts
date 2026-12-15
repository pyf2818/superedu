/**
 * 任务动作路由：续跑追问、回填选择题答案、取消任务。
 * 与 tasks.ts 分开是因为这三件事都属于「对已有任务动手」，而不是「查任务」或「交任务」。
 */
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';
import { ownTask, type RuntimePicker } from './tasks.ts';

export function registerTaskActionRoutes(
  router: Router,
  runtimeFor: RuntimePicker,
  audit: AuditStore,
): void {
  /**
   * 同一任务内继续追问：接着既有计划、对话历史与产物往下跑。
   * 任务号不变，所以前端那条 SSE 订阅不用重连；新内容直接续在同一流上。
   */
  router.post('/api/v1/tasks/:id/messages', async ({ req, res, params, identity }) => {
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
    if (!ownTask(runtime, params.id ?? '', identity?.userId ?? '')) {
      sendJson(res, 404, { error: 'not_found', message: '任务不存在' });
      return;
    }
    const modelState = runtime.modelState();
    if (!modelState.ready) {
      sendJson(res, 409, {
        error: 'model_required',
        message: '当前没有可用模型，追问未受理',
        hint: modelState.hint,
        model: modelState.label,
      });
      return;
    }
    const result = runtime.continue(params.id ?? '', prompt);
    if (!result.ok) {
      const gone = result.error === 'not_found' || result.error === 'no_state';
      sendJson(res, gone ? 404 : 409, {
        error: result.error ?? 'continue_failed',
        message: gone
          ? '这个任务已经没有可续跑的状态了（服务可能已重启）：请新建一轮对话'
          : '任务当前无法继续追问',
      });
      return;
    }
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'anonymous', name: identity?.name ?? '' },
      action: 'task.continue',
      target: params.id ?? '',
      outcome: 'ok',
      detail: { chars: prompt.length },
    });
    sendJson(res, 202, {
      taskId: params.id ?? '',
      platform: runtime.get(params.id ?? '')?.platform ?? '',
      model: modelState.label,
      stream: '/api/v1/tasks/' + (params.id ?? '') + '/stream',
    });
  });

  /**
   * 断点恢复：服务重启后从落盘检查点接着跑长任务。
   * 任务号不变，产物与计划都从检查点还原，用户不用重新提一遍需求。
   */
  router.post('/api/v1/tasks/:id/resume', ({ res, params, identity }) => {
    const taskId = params.id ?? '';
    const runtime = runtimeFor(identity);
    const modelState = runtime.modelState();
    if (!modelState.ready) {
      sendJson(res, 409, {
        error: 'model_required',
        message: '当前没有可用模型，断点恢复未受理',
        hint: modelState.hint,
        model: modelState.label,
      });
      return;
    }
    // 归属校验：别人的任务一律按「不存在」回，不泄露断点内容
    const owner = runtime.resumable().find((t) => t.id === taskId);
    if (!owner || (owner.ownerId && owner.ownerId !== (identity?.userId ?? ''))) {
      sendJson(res, 404, { error: 'not_found', message: '没有可恢复的任务：可能已经跑完，或不属于当前账号' });
      return;
    }
    const result = runtime.resume(taskId);
    if (!result.ok) {
      const gone = result.error === 'not_found' || result.error === 'already_finished';
      sendJson(res, gone ? 404 : 409, {
        error: result.error ?? 'resume_failed',
        message: gone
          ? '这个任务没有可恢复的断点（可能已经跑完，或检查点已被清理）'
          : '任务当前无法恢复',
      });
      return;
    }
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'anonymous', name: identity?.name ?? '' },
      action: 'task.resume',
      target: taskId,
      outcome: 'ok',
      detail: { platform: owner.platform, cursor: owner.plan.length },
    });
    sendJson(res, 202, {
      taskId,
      platform: owner.platform,
      model: modelState.label,
      stream: '/api/v1/tasks/' + taskId + '/stream',
    });
  });

  /**
   * 回填一道选择题的答案：模型在 AskUserQuestion 上挂起时，界面用它把任务放行。
   */
  router.post('/api/v1/tasks/:id/questions/:questionId', async ({ req, res, params, identity }) => {
    let body: Record<string, unknown> = {};
    try {
      body = await readBody(req);
    } catch {
      body = {};
    }
    const answer = asString(body.answer).trim();
    if (!answer) {
      sendJson(res, 400, { error: 'answer_required', message: '缺少 answer 字段' });
      return;
    }
    const runtime = runtimeFor(identity);
    if (!ownTask(runtime, params.id ?? '', identity?.userId ?? '')) {
      sendJson(res, 404, { error: 'not_found', message: '任务不存在' });
      return;
    }
    const ok = runtime.answerQuestion(params.questionId ?? '', answer);
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'anonymous', name: identity?.name ?? '' },
      action: 'task.answer',
      target: (params.id ?? '') + '#' + (params.questionId ?? ''),
      outcome: ok ? 'ok' : 'error',
      detail: { chars: answer.length },
    });
    sendJson(res, ok ? 200 : 404, { ok });
  });

  router.post('/api/v1/tasks/:id/cancel', ({ res, params, identity }) => {
    if (!ownTask(runtimeFor(identity), params.id ?? '', identity?.userId ?? '')) {
      sendJson(res, 404, { error: 'not_found', message: '任务不存在' });
      return;
    }
    const ok = runtimeFor(identity).cancel(params.id ?? '');
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'anonymous', name: identity?.name ?? '' },
      action: 'task.cancel',
      target: params.id ?? '',
      outcome: ok ? 'ok' : 'error',
    });
    sendJson(res, ok ? 200 : 404, { ok });
  });
}
