/**
 * 游客试用会话：与正式账号彻底分开——只在内存里，不写 auth.json，服务重启即失效。
 * 为什么不做成种子账号：游客要能「写」但不能把数据留在正式库里，所以它拿到的是一个
 * 独立试用沙箱（trialId），而不是一条正式用户记录。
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
  /** 吊销并返回 trialId，供调用方清理试用沙箱目录 */
  revoke(token: string): { revoked: boolean; trialId?: string };
  sweep(): number;
  size(): number;
}

export const GUEST_TTL_MS = 2 * 3600 * 1000;

function randomId(prefix: string): string {
  return prefix + newToken().slice(4, 16);
}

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
      const trialId = randomId('g-');
      const expiresAt = now() + ttlMs;
      const identity: Identity = {
        userId: 'u-' + trialId,
        account: 'guest.' + trialId,
        name: '游客（试用）',
        role,
        orgId: 'ou-college-01',
        orgName: '信息工程学院 · 游客试用',
        readOnly: false,
        guest: true,
        trialId,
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
      return { revoked: true, trialId: entry.identity.trialId };
    },

    sweep,
    size: () => entries.size,
  };
}