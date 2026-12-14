/** 组织与成员目录：院系 → 专业 → 班级，成员含角色与状态；角色变更/停用由调用方写审计 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type OrgUnitKind = 'college' | 'major' | 'class';
export type MemberRole = 'teacher' | 'student' | 'org_admin' | 'auditor';
export type MemberStatus = 'active' | 'disabled';

export interface OrgUnit { id: string; name: string; kind: OrgUnitKind; parentId: string | null }

export interface Member {
  id: string;
  name: string;
  account: string;
  role: MemberRole;
  unitId: string | null;
  status: MemberStatus;
  joinedAt: number;
}

export interface OrgState { units: OrgUnit[]; members: Member[] }

export interface OrgSummary {
  units: number;
  members: number;
  disabled: number;
  byRole: { role: string; count: number }[];
  byKind: { kind: string; count: number }[];
}

export interface MemberFilter { unitId?: string; role?: MemberRole; q?: string; limit?: number }

export type UnitResult = { ok: true; unit: OrgUnit } | { ok: false; message: string };
export type MemberResult = { ok: true; member: Member } | { ok: false; message: string };

export interface OrgStore {
  state: OrgState;
  save(): void;
  listUnits(kind?: OrgUnitKind): OrgUnit[];
  listMembers(filter?: MemberFilter): Member[];
  addUnit(input: { name: string; kind: OrgUnitKind; parentId?: string | null }): UnitResult;
  upsertMember(input: { name: string; account: string; role: MemberRole; unitId?: string | null }): MemberResult;
  setRole(id: string, role: MemberRole): Member | undefined;
  setStatus(id: string, status: MemberStatus): Member | undefined;
  summary(): OrgSummary;
}

/** 出厂结构：与技术栈演示身份对齐（u-teacher-001 等），便于登录里程碑接入后直接沿用 */
function seed(): OrgState {
  const now = Date.now();
  return {
    units: [
      { id: 'ou-college-01', name: '信息工程学院', kind: 'college', parentId: null },
      { id: 'ou-major-soft', name: '软件技术', kind: 'major', parentId: 'ou-college-01' },
      { id: 'ou-major-net', name: '计算机网络技术', kind: 'major', parentId: 'ou-college-01' },
      { id: 'ou-class-2301', name: '计应2301', kind: 'class', parentId: 'ou-major-soft' },
      { id: 'ou-class-2302', name: '软件2302', kind: 'class', parentId: 'ou-major-soft' },
      { id: 'ou-class-2303', name: '网络2303', kind: 'class', parentId: 'ou-major-net' },
    ],
    members: [
      { id: 'u-teacher-001', name: '张老师', account: 'zhang.teacher', role: 'teacher', unitId: 'ou-major-soft', status: 'active', joinedAt: now },
      { id: 'u-teacher-002', name: '李老师', account: 'li.teacher', role: 'teacher', unitId: 'ou-major-net', status: 'active', joinedAt: now },
      { id: 'u-student-001', name: '小林', account: 'lin.student', role: 'student', unitId: 'ou-class-2302', status: 'active', joinedAt: now },
      { id: 'u-student-002', name: '小周', account: 'zhou.student', role: 'student', unitId: 'ou-class-2303', status: 'active', joinedAt: now },
      { id: 'u-org-001', name: '管理员', account: 'admin.ict', role: 'org_admin', unitId: null, status: 'active', joinedAt: now },
      { id: 'u-auditor-001', name: '审计员', account: 'auditor.ict', role: 'auditor', unitId: null, status: 'active', joinedAt: now },
      // 游客演示账号：与 auth 目录的 guest.demo 同一条身份，归属学院级单元，便于管理员在组织页停用
      { id: 'u-guest-001', name: '游客（演示）', account: 'guest.demo', role: 'teacher', unitId: 'ou-college-01', status: 'active', joinedAt: now },
    ],
  };
}

function load(file: string): OrgState {
  if (!existsSync(file)) return seed();
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<OrgState>;
    return {
      units: Array.isArray(parsed.units) && parsed.units.length ? parsed.units : seed().units,
      members: Array.isArray(parsed.members) ? parsed.members : seed().members,
    };
  } catch {
    return seed();
  }
}

const ROLE_ORDER: MemberRole[] = ['teacher', 'student', 'org_admin', 'auditor'];
const KIND_ORDER: OrgUnitKind[] = ['college', 'major', 'class'];

let seq = 0;

function idFor(role: MemberRole): string {
  seq += 1;
  return 'u-' + role + '-' + String(seq).padStart(3, '0') + Date.now().toString(36).slice(-3);
}

export function createOrgStore(file: string): OrgStore {
  mkdirSync(dirname(file), { recursive: true });
  const state = load(file);
  // 组织成员随版本扩容时补齐缺失成员（不动既有成员的角色与状态），与 auth 账号目录同一思路
  for (const member of seed().members) {
    if (!state.members.some((m) => m.id === member.id)) state.members.push(member);
  }
  const save = (): void => {
    writeFileSync(file, JSON.stringify(state, null, 2), 'utf8');
  };
  save();
  return {
    state,
    save,
    listUnits: (kind) => state.units.filter((u) => !kind || u.kind === kind),
    listMembers(filter = {}) {
      const limit = Math.min(Math.max(filter.limit ?? 100, 1), 300);
      const q = (filter.q ?? '').trim().toLowerCase();
      return state.members
        .filter((m) => (!filter.unitId || m.unitId === filter.unitId) && (!filter.role || m.role === filter.role))
        .filter((m) => !q || m.name.toLowerCase().includes(q) || m.account.toLowerCase().includes(q))
        .slice(0, limit);
    },
    addUnit(input) {
      const name = input.name.trim();
      if (name.length < 2) return { ok: false, message: '名称至少 2 个字' };
      if (state.units.some((u) => u.name === name)) return { ok: false, message: '同名单元已存在' };
      const parentId = input.parentId ?? null;
      if (input.kind !== 'college' && !parentId) return { ok: false, message: '非院系单元必须指定上级' };
      seq += 1;
      const unit: OrgUnit = { id: 'ou-' + input.kind + '-' + seq + Date.now().toString(36).slice(-3), name, kind: input.kind, parentId };
      state.units.push(unit);
      save();
      return { ok: true, unit };
    },
    upsertMember(input) {
      const name = input.name.trim();
      const account = input.account.trim();
      if (name.length < 2 || account.length < 4) return { ok: false, message: '姓名与账号需填写完整' };
      const existing = state.members.find((m) => m.account === account);
      if (existing) {
        existing.name = name;
        existing.role = input.role;
        existing.unitId = input.unitId ?? existing.unitId;
        save();
        return { ok: true, member: existing };
      }
      const member: Member = { id: idFor(input.role), name, account, role: input.role, unitId: input.unitId ?? null, status: 'active', joinedAt: Date.now() };
      state.members.push(member);
      save();
      return { ok: true, member };
    },
    setRole(id, role) {
      const member = state.members.find((m) => m.id === id);
      if (!member) return undefined;
      member.role = role;
      save();
      return member;
    },
    setStatus(id, status) {
      const member = state.members.find((m) => m.id === id);
      if (!member) return undefined;
      member.status = status;
      save();
      return member;
    },
    summary() {
      const byRole = ROLE_ORDER.map((role) => ({ role, count: state.members.filter((m) => m.role === role).length }));
      const byKind = KIND_ORDER.map((kind) => ({ kind, count: state.units.filter((u) => u.kind === kind).length }));
      return {
        units: state.units.length,
        members: state.members.length,
        disabled: state.members.filter((m) => m.status === 'disabled').length,
        byRole,
        byKind,
      };
    },
  };
}
