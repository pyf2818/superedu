/**
 * 电脑控制通道路由：状态 → 逐次授权 → 执行 → 停止。
 *
 * 每一步都能单独拒绝：
 *   - 角色不够 → 403（学生不能驱动教师机桌面）；
 *   - 动作越界 → 400（白名单/坐标/系统热键由内核统一判定）；
 *   - 指纹不符或已过期 → 409（授权与执行必须是同一个动作）；
 *   - 代理没起或 key 不对 → 如实报 502/409，不假装执行成功。
 * 只读观察（窗口列表、截屏）不在这里，它不需要授权，走 computer.observe。
 */
import type { InputAction } from '../../../../agent-runtime/src/tools/computer/input.ts';
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';
import {
  authorizeAction, computerAgentStatus, pendingOf, runAuthorizedAction, stopComputerAgent,
} from '../channels/computer.ts';

const READ_ROLES = ['teacher', 'org_admin', 'auditor'] as const;
const WRITE_ROLES = ['teacher', 'org_admin'] as const;

function parseAction(raw: unknown): InputAction | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const rec = raw as Record<string, unknown>;
  const kind = asString(rec.kind).trim() as InputAction['kind'];
  if (!kind) return null;
  const num = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
  return {
    kind,
    x: num(rec.x),
    y: num(rec.y),
    text: typeof rec.text === 'string' ? rec.text : undefined,
    key: typeof rec.key === 'string' ? rec.key : undefined,
    button: rec.button === 'right' ? 'right' : rec.button === 'left' ? 'left' : undefined,
    amount: num(rec.amount),
  };
}

export function registerChannelComputerRoutes(router: Router, workspaceRoot: string, audit: AuditStore): void {
  router.get('/api/v1/channel/computer/status', async ({ res }) => {
    const status = await computerAgentStatus();
    sendJson(res, 200, {
      ...status,
      note: status.state === 'ready'
        ? '键鼠动作需要逐次授权：先 POST /channel/computer/actions 生成授权，再用返回的指纹 POST .../run 执行'
        : '未就绪时不会执行任何输入动作；只读观察（窗口/截屏）仍然可用',
    });
  }, { roles: [...READ_ROLES] });

  router.post('/api/v1/channel/computer/actions', async ({ req, res, identity }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req, 64 * 1024);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_body', message: err instanceof Error ? err.message : '请求体无法解析' });
      return;
    }
    const action = parseAction(body.action);
    if (!action) {
      sendJson(res, 400, { error: 'action_required', message: '需要 action（{kind, x, y, text, key, button, amount}）' });
      return;
    }
    const result = authorizeAction(workspaceRoot, identity?.userId ?? 'anonymous', { action, expectTitle: asString(body.expectTitle) });
    if (!result.ok) {
      audit.record({
        actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'teacher', name: identity?.name ?? '' },
        action: 'channel.computer.authorize', target: action.kind, outcome: 'denied',
        detail: { code: result.code, message: result.message, action },
      });
      sendJson(res, 400, { error: result.code, message: result.message });
      return;
    }
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'teacher', name: identity?.name ?? '' },
      action: 'channel.computer.authorize', target: result.pending.id, outcome: 'ok',
      detail: { action, expectTitle: result.pending.expectTitle, fingerprint: result.pending.fingerprint.slice(0, 12) },
    });
    sendJson(res, 201, {
      pending: result.pending,
      confirmHint: '请核对动作与目标窗口；确认后带同一指纹调用 /channel/computer/actions/' + result.pending.id + '/run 才会真正执行（5 分钟内有效，仅一次）',
    });
  }, { roles: [...WRITE_ROLES] });

  router.post('/api/v1/channel/computer/actions/:id/run', async ({ req, res, params, identity }) => {
    let body: Record<string, unknown> = {};
    try {
      body = await readBody(req, 64 * 1024);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_body', message: err instanceof Error ? err.message : '请求体无法解析' });
      return;
    }
    const id = asString(params.id).trim();
    const target = pendingOf(workspaceRoot, id);
    if (!target) {
      sendJson(res, 404, { error: 'not_found', message: '没有这条待执行授权：' + id });
      return;
    }
    const outcome = await runAuthorizedAction(workspaceRoot, id, asString(body.fingerprint).trim());
    const status = outcome.ok ? 200 : outcome.code === 'not_found' ? 404
      : outcome.code === 'agent_unreachable' ? 502 : outcome.code === 'agent_not_configured' ? 409 : 409;
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'teacher', name: identity?.name ?? '' },
      action: 'channel.computer.run', target: id, outcome: outcome.ok ? 'ok' : 'denied',
      detail: { code: outcome.code, message: outcome.message, action: target.action },
    });
    sendJson(res, status, {
      ok: outcome.ok,
      code: outcome.code,
      message: outcome.message,
      pending: outcome.pending ?? target,
      agent: outcome.agent ?? null,
    });
  }, { roles: [...WRITE_ROLES] });

  router.post('/api/v1/channel/computer/stop', async ({ res, identity }) => {
    const stopped = await stopComputerAgent();
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'teacher', name: identity?.name ?? '' },
      action: 'channel.computer.stop', target: 'local-agent', outcome: stopped.ok ? 'ok' : 'error',
      detail: { message: stopped.message },
    });
    sendJson(res, stopped.ok ? 200 : 502, stopped);
  }, { roles: [...WRITE_ROLES] });
}