/** 治理路由（M7）：审计查询与成本用量看板。只读接口，且限定管理/审计角色。
 * 角色来自会话：请求里带的 role 参数不参与判定，避免越权窥探全平台审计 */
import type { ServerResponse } from 'node:http';
import type { Router } from '../http/router.ts';
import { sendJson } from '../http/respond.ts';
import { sideOf } from '../http/identity.ts';
import type { AuditOutcome, AuditStore } from '../audit/store.ts';
import { buildUsageReport } from '../usage/report.ts';

/** 治理数据的读取角色：管理端与审计员；教师/学生一律 403（要查自己的用量请走个人页） */
const READER_ROLES = new Set(['org_admin', 'auditor']);

/** 会话角色 → 治理判定用角色：非管理与审计按教师侧处理（随后被 denyIfNotReader 拒绝） */
function readerRole(identity: { role: string } | null): string {
  return identity?.role ?? sideOf('student');
}

function denyIfNotReader(res: ServerResponse, role: string): boolean {
  if (READER_ROLES.has(role)) return false;
  sendJson(res, 403, { error: 'forbidden', message: '审计与用量只对 org_admin / auditor 开放' });
  return true;
}

function asDays(value: string | null, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.floor(n), 90);
}

export function registerGovernanceRoutes(router: Router, audit: AuditStore, workspaceRoot: string): void {
  router.get('/api/v1/audit', ({ res, query, identity }) => {
    const role = readerRole(identity);
    if (denyIfNotReader(res, role)) return;
    const days = asDays(query.get('days'), 7);
    const outcome = query.get('outcome');
    const limit = asDays(query.get('limit'), 100);
    const items = audit.list({
      since: Date.now() - days * 86400000,
      action: query.get('action') ?? undefined,
      actorId: query.get('actorId') ?? undefined,
      ...(outcome === 'ok' || outcome === 'denied' || outcome === 'error' ? { outcome: outcome as AuditOutcome } : {}),
      limit,
    });
    sendJson(res, 200, { items, count: items.length, windowDays: days, stats: audit.stats(days) });
  });

  router.get('/api/v1/audit/stats', ({ res, query, identity }) => {
    const role = readerRole(identity);
    if (denyIfNotReader(res, role)) return;
    const days = asDays(query.get('days'), 7);
    sendJson(res, 200, audit.stats(days));
  });

  router.get('/api/v1/usage', ({ res, query, identity }) => {
    const role = readerRole(identity);
    if (denyIfNotReader(res, role)) return;
    const days = asDays(query.get('days'), 14);
    sendJson(res, 200, buildUsageReport(workspaceRoot, days));
  });
}