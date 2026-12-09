/**
 * 出厂账号目录：与组织成员目录（org.json 种子）一一对应，u-teacher-001 等 ID 从 M0 起就在用，
 * 这里只补上「凭据」与「归属」，不改身份口径。
 * 注意：这是校内试点的本地账号口令；生产接入学校统一身份认证（CAS/OIDC）时，
 * 只需替换本目录与 service.login 的凭据校验，上游会话与权限判定不变。
 */
import type { UserRole } from '../../../../packages/sdk/src/index.ts';

export interface AuthUserSeed {
  id: string;
  account: string;
  name: string;
  role: UserRole;
  orgId: string;
  orgName: string;
  /** 仅用于首次初始化落库（随后只存 scrypt 散列） */
  password: string;
}

export const SEED_USERS: AuthUserSeed[] = [
  { id: 'u-teacher-001', account: 'zhang.teacher', name: '张老师', role: 'teacher', orgId: 'ou-major-soft', orgName: '信息工程学院 · 软件技术', password: 'Teach@2026' },
  { id: 'u-teacher-002', account: 'li.teacher', name: '李老师', role: 'teacher', orgId: 'ou-major-net', orgName: '信息工程学院 · 计算机网络技术', password: 'Teach@2026' },
  { id: 'u-student-001', account: 'lin.student', name: '小林', role: 'student', orgId: 'ou-class-2302', orgName: '信息工程学院 · 软件2302', password: 'Study@2026' },
  { id: 'u-student-002', account: 'zhou.student', name: '小周', role: 'student', orgId: 'ou-class-2303', orgName: '信息工程学院 · 网络2303', password: 'Study@2026' },
  { id: 'u-org-001', account: 'admin.ict', name: '管理员', role: 'org_admin', orgId: 'ou-college-01', orgName: '信息工程学院', password: 'Admin@2026' },
  { id: 'u-auditor-001', account: 'auditor.ict', name: '审计员', role: 'auditor', orgId: 'ou-college-01', orgName: '信息工程学院', password: 'Audit@2026' },
  // 冒烟专用学生：练习链路用它跑，避免污染演示学生 u-student-001 的作答与报告历史
  { id: 'u-student-smoke', account: 'smoke.student', name: '冒烟学生', role: 'student', orgId: 'ou-class-2301', orgName: '信息工程学院 · 计应2301', password: 'Study@2026' },
];

export function seedByAccount(account: string): AuthUserSeed | undefined {
  const key = account.trim().toLowerCase();
  return SEED_USERS.find((u) => u.account === key);
}