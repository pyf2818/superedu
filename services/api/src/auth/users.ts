/**
 * 出厂账号目录：与组织成员目录（org.json 种子）一一对应，u-teacher-001 等 ID 从 M0 起就在用。
 * 这里只补上「凭据」与「归属」，不改身份口径。
 *
 * 凭据纪律：本文件不保存明文口令，只保存 salt + scrypt 散列（scryptSync(password, salt, 64)）。
 * 首次初始化与账号扩容时直接用散列落库，登录时由 verifyPassword 做恒定时间比较。
 * 生产接入学校统一身份认证（CAS/OIDC）时，只需替换本目录与 service.login 的凭据校验。
 * 明文初始口令只在交付文档与冒烟脚本里作为测试数据出现，不进运行时源码。
 */
import type { UserRole } from '../../../../packages/sdk/src/index.ts';
import type { PasswordHash } from './password.ts';

export interface AuthUserSeed {
  id: string;
  account: string;
  name: string;
  role: UserRole;
  orgId: string;
  orgName: string;
  /** 口令散列（不再保存明文）；salt 固定以便仓库可复现，生产换 CAS/OIDC 后整体替换 */
  credential: PasswordHash;
}

const TEACH_CRED: PasswordHash = {
  salt: '736565643a752d746561636865722d30',
  hash: '17307bc22de7c3513259874c2d338ec56b2d70071df995fbf0d2d56f5175c517e99a5f641789871f717998b100ece7bc75107ef1f985d4033cb470259537d1c2',
};
const STUDENT_CRED: PasswordHash = {
  salt: '736565643a752d73747564656e742d30',
  hash: '368411f53b1ad40edc790c6a9218fd53d656b0fd3201eb8130fd299d49c1374d9f42ec548d38f86e5a2ad5ae9e66e25a4615eaf1a9176d20e42b72ded3998bcd',
};
const ADMIN_CRED: PasswordHash = {
  salt: '736565643a752d6f72672d303031',
  hash: 'a1ad50845894fb9e3ac9595ba95f39d52688d9f40f05da1e8bbf5f57acf96b9d6a7f830425d4fb582d729b9d71c9e384c4610e7d75050327664f7d1cf4e68306',
};
const AUDITOR_CRED: PasswordHash = {
  salt: '736565643a752d61756469746f722d30',
  hash: 'b53e84ca1ac97328095df0d4867e26121c2c5d4e4ee2b463f3776442a70fdaf592c698de399d3ff5710b46c9e930c4a7c19cb1669b46841a11ce09ea684e5021',
};
const SMOKE_CRED: PasswordHash = {
  salt: '736565643a752d73747564656e742d73',
  hash: '07c0afaa9500065e52add2d28e460ca487b4666899c5af509613618e5da3516c864f7963cc8e1d0eb93a2395a2882905c2021a0c024dfd062e493472bea8b7ca',
};

export const SEED_USERS: AuthUserSeed[] = [
  { id: 'u-teacher-001', account: 'zhang.teacher', name: '张老师', role: 'teacher', orgId: 'ou-major-soft', orgName: '信息工程学院 · 软件技术', credential: TEACH_CRED },
  { id: 'u-teacher-002', account: 'li.teacher', name: '李老师', role: 'teacher', orgId: 'ou-major-net', orgName: '信息工程学院 · 计算机网络技术', credential: TEACH_CRED },
  { id: 'u-student-001', account: 'lin.student', name: '小林', role: 'student', orgId: 'ou-class-2302', orgName: '信息工程学院 · 软件2302', credential: STUDENT_CRED },
  { id: 'u-student-002', account: 'zhou.student', name: '小周', role: 'student', orgId: 'ou-class-2303', orgName: '信息工程学院 · 网络2303', credential: STUDENT_CRED },
  { id: 'u-org-001', account: 'admin.ict', name: '管理员', role: 'org_admin', orgId: 'ou-college-01', orgName: '信息工程学院', credential: ADMIN_CRED },
  { id: 'u-auditor-001', account: 'auditor.ict', name: '审计员', role: 'auditor', orgId: 'ou-college-01', orgName: '信息工程学院', credential: AUDITOR_CRED },
  // 冒烟专用学生：练习链路用它跑，避免污染演示学生 u-student-001 的作答与报告历史
  { id: 'u-student-smoke', account: 'smoke.student', name: '冒烟学生', role: 'student', orgId: 'ou-class-2301', orgName: '信息工程学院 · 计应2301', credential: SMOKE_CRED },
];

export function seedByAccount(account: string): AuthUserSeed | undefined {
  const key = account.trim().toLowerCase();
  return SEED_USERS.find((u) => u.account === key);
}