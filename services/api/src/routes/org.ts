/**
 * 组织与成员路由：结构维护与角色分配限管理角色，每次写操作都写审计。
 * 身份口径：操作人一律取会话；请求里的 role/actorId 不再作为判定依据。
 */
import type { ServerResponse } from 'node:http';
import type { UserRole } from '../../../../packages/sdk/src/index.ts';
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';
import type { MemberRole, MemberStatus, OrgStore, OrgUnitKind } from '../org/store.ts';

const MANAGER_ROLES = new Set(['org_admin', 'auditor']);

/** 角色取会话；无会话时给最低权限侧，随后被 denyIfNotManager 拒绝 */
function sessionRole(identity: { role: UserRole } | null): UserRole {
  return identity?.role ?? 'teacher';
}

function denyIfNotManager(res: ServerResponse, role: UserRole): boolean {
  if (MANAGER_ROLES.has(role)) return false;
  sendJson(res, 403, { error: 'forbidden', message: '组织与成员只对 org_admin / auditor 开放' });
  return true;
}

function asMemberRole(value: string): MemberRole {
  if (value === 'student' || value === 'org_admin' || value === 'auditor') return value;
  return 'teacher';
}

function asKind(value: string): OrgUnitKind {
  if (value === 'major' || value === 'class') return value;
  return 'college';
}

export interface OrgHooks {
  /** 成员被停用时同步吊销其全部会话：停用必须立刻生效，不能等票据过期 */
  onMemberDisabled?: (memberId: string) => void;
}

export function registerOrgRoutes(router: Router, org: OrgStore, audit: AuditStore, hooks: OrgHooks = {}): void {
  router.get('/api/v1/org/tree', ({ res, identity }) => {
    const role = sessionRole(identity);
    if (denyIfNotManager(res, role)) return;
    const units = org.listUnits();
    const byKind = (kind: OrgUnitKind) => units.filter((u) => u.kind === kind);
    sendJson(res, 200, {
      units,
      colleges: byKind('college'),
      majors: byKind('major'),
      classes: byKind('class'),
      summary: org.summary(),
    });
  });

  router.get('/api/v1/org/members', ({ res, query, identity }) => {
    const role = sessionRole(identity);
    if (denyIfNotManager(res, role)) return;
    const rawRole = query.get('memberRole') ?? '';
    const memberRole = rawRole ? asMemberRole(rawRole) : undefined;
    const items = org.listMembers({
      ...(query.get('unitId') ? { unitId: query.get('unitId') ?? '' } : {}),
      ...(memberRole ? { role: memberRole } : {}),
      q: query.get('q') ?? '',
    });
    sendJson(res, 200, { items, count: items.length, summary: org.summary() });
  });

  router.post('/api/v1/org/units', async ({ req, res, identity }) => {
    const body = await readBody(req);
    const role = sessionRole(identity);
    if (denyIfNotManager(res, role)) return;
    const outcome = org.addUnit({
      name: asString(body.name),
      kind: asKind(asString(body.kind, 'class')),
      parentId: asString(body.parentId) || null,
    });
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role, name: identity?.name ?? '' },
      action: 'org.unit.create',
      target: outcome.ok ? outcome.unit.id : asString(body.name),
      outcome: outcome.ok ? 'ok' : 'denied',
      detail: { kind: asString(body.kind), message: outcome.ok ? undefined : outcome.message },
    });
    if (!outcome.ok) { sendJson(res, 400, { error: 'bad_unit', message: outcome.message }); return; }
    sendJson(res, 201, { unit: outcome.unit, summary: org.summary() });
  });

  router.post('/api/v1/org/members', async ({ req, res, identity }) => {
    const body = await readBody(req);
    const role = sessionRole(identity);
    if (denyIfNotManager(res, role)) return;
    const outcome = org.upsertMember({
      name: asString(body.name),
      account: asString(body.account),
      role: asMemberRole(asString(body.memberRole, 'student')),
      unitId: asString(body.unitId) || null,
    });
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role, name: identity?.name ?? '' },
      action: 'org.member.upsert',
      target: outcome.ok ? outcome.member.id : asString(body.account),
      outcome: outcome.ok ? 'ok' : 'denied',
      detail: { memberRole: asString(body.memberRole), unitId: asString(body.unitId) },
    });
    if (!outcome.ok) { sendJson(res, 400, { error: 'bad_member', message: outcome.message }); return; }
    sendJson(res, 201, { member: outcome.member, summary: org.summary() });
  });

  router.post('/api/v1/org/members/:id/role', async ({ req, res, params, identity }) => {
    const body = await readBody(req);
    const role = sessionRole(identity);
    if (denyIfNotManager(res, role)) return;
    const nextRole = asMemberRole(asString(body.memberRole, 'student'));
    const member = org.setRole(params.id ?? '', nextRole);
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role, name: identity?.name ?? '' },
      action: 'org.member.role',
      target: params.id ?? '',
      outcome: member ? 'ok' : 'denied',
      detail: { memberRole: nextRole },
    });
    if (!member) { sendJson(res, 404, { error: 'not_found', message: '成员不存在' }); return; }
    sendJson(res, 200, { member, summary: org.summary() });
  });

  router.post('/api/v1/org/members/:id/status', async ({ req, res, params, identity }) => {
    const body = await readBody(req);
    const role = sessionRole(identity);
    if (denyIfNotManager(res, role)) return;
    const status: MemberStatus = asString(body.memberStatus) === 'disabled' ? 'disabled' : 'active';
    const member = org.setStatus(params.id ?? '', status);
    if (member && status === 'disabled') hooks.onMemberDisabled?.(member.id);
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role, name: identity?.name ?? '' },
      action: 'org.member.status',
      target: params.id ?? '',
      outcome: member ? 'ok' : 'denied',
      detail: { memberStatus: status },
    });
    if (!member) { sendJson(res, 404, { error: 'not_found', message: '成员不存在' }); return; }
    sendJson(res, 200, { member, summary: org.summary() });
  });
}