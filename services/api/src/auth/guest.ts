/**
 * 游客试用会话：不校验口令、不建新账号，但数据写进正式工作区。
 *
 * 口径变化（本轮）：过去游客拿到的是「独立试用沙箱 + 内存身份」，登出删目录、重启清池，
 * 等于试用期间的一切产物退出即消失。现在游客按教师/学生两个固定身份落到正式库，
 * 产物、上传、课堂资料都能留下来，下次再点「游客进入」还是同一份工作区。
 *
 * 保留的部分：会话票据仍只驻内存（重启即需重新进入），但数据不再跟着会话一起消失。
 */
import { newToken, sha256 } from './password.ts';
import type { Identity } from './service.ts';
import type { UserRole } from '../../../../packages/sdk/src/index.ts';

export interface GuestSession {
  identity: Identity;
  expiresAt: number;
  userAgent: string;
}

interface Entry extends GuestSession {
  tokenHash: string;
}

export interface GuestSessions {
  issue(input: { role: UserRole; userAgent?: string }): { token: string; expiresAt: number; identity: Identity };
  /** 传入票据本体，命中则返回会话（内部按散列比对，内存里不留明文票据） */
  resolve(token: string): GuestSession | null;
  revoke(token: string): { revoked: boolean };
  sweep(): number;
  size(): number;
}

export const GUEST_TTL_MS = 2 * 3600 * 1000;

/** 两个固定游客身份：教师侧与学生侧各一个，工作区互不覆盖，且都能跨会话复用 */
const GUEST_ROSTER: Record<'teacher' | 'student', { userId: string; account: string; name: string; orgId: string; orgName: string }> = {
  teacher: {
    userId: 'u-guest-teacher-001',
    account: 'guest.visitor',
    name: '游客（演示）',
    orgId: 'ou-college-01',
    orgName: '信息工程学院 · 访客',
  },
  student: {
    userId: 'u-guest-student-001',
    account: 'guest.student',
    name: '游客（学生）',
    orgId: 'ou-class-2301',
    orgName: '信息工程学院 · 游客试用',
  },
};

export function createGuestSessions(opts: { ttlMs?: number; now?: () => number } = {}): GuestSessions {
  const ttlMs = opts.ttlMs ?? GUEST_TTL_MS;
  const now = opts.now ?? (() => Date.now());
  const entries = new Map<string, Entry>();

  function sweep(): number {
    const t = now();
    let removed = 0;
    for (const [hash, entry] of entries) {
      if (entry.expiresAt <= t) {
        entries.delete(hash);
        removed += 1;
      }
    }
    return removed;
  }

  return {
    issue({ role, userAgent }) {
      sweep();
      const token = newToken();
      const expiresAt = now() + ttlMs;
      const roster = GUEST_ROSTER[role === 'student' ? 'student' : 'teacher'];
      const identity: Identity = {
        userId: roster.userId,
        account: roster.account,
        name: roster.name,
        role: role === 'student' ? 'student' : 'teacher',
        orgId: roster.orgId,
        orgName: roster.orgName,
        // 游客可写：既然产物入库，就不再设只读闸门
        readOnly: false,
        guest: true,
      };
      entries.set(sha256(token), { tokenHash: sha256(token), identity, expiresAt, userAgent: userAgent ?? '' });
      return { token, expiresAt, identity };
    },

    resolve(token) {
      if (!token) return null;
      sweep();
      const entry = entries.get(sha256(token));
      if (!entry || entry.expiresAt <= now()) return null;
      return { identity: entry.identity, expiresAt: entry.expiresAt, userAgent: entry.userAgent };
    },

    revoke(token) {
      if (!token) return { revoked: false };
      const hash = sha256(token);
      const entry = entries.get(hash);
      if (!entry) return { revoked: false };
      entries.delete(hash);
      return { revoked: true };
    },

    sweep,
    size: () => entries.size,
  };
}