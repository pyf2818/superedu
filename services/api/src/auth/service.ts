/**
 * 认证服务：登录 / 会话解析 / 登出 / 会话清单。
 * 口径：
 *  - 会话票据 12 小时有效，活跃使用自动续期（滑动）；每账号最多 5 个并发会话，超出挤掉最旧的。
 *  - 连续 5 次口令失败锁定 5 分钟；失败计数在成功登录后清零。
 *  - 登录失败一律返回同一条 message（不区分「账号不存在」与「口令错误」），避免账号枚举。
 *  - 会话票据只在响应里出现一次，库中只存 sha256 散列。
 */
import { newToken, sha256, verifyPassword } from './password.ts';
import type { AuthStore, StoredUser } from './store.ts';
import type { ExternalIdentity } from './oidc.ts';
import type { UserRole } from '../../../../packages/sdk/src/index.ts';
import { createGuestSessions } from './guest.ts';
import { addAccount } from './accounts.ts';

export interface Identity {
  userId: string;
  account: string;
  name: string;
  role: UserRole;
  orgId: string;
  orgName: string;
  /** 只读账号（游客/访客）：统一入口据此拒绝写操作 */
  readOnly: boolean;
  /** 游客试用会话：可写，但写入只落在试用沙箱，正式库一律拒绝 */
  guest?: boolean;
  /** 试用沙箱标识：工作区隔离与登出清理都按它走 */
  trialId?: string;
}

export interface SessionRecord {
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  userAgent: string;
}

export type LoginOutcome =
  | { ok: true; token: string; expiresAt: number; identity: Identity }
  | { ok: false; reason: 'invalid_credentials' | 'locked' | 'disabled'; lockedUntil?: number };

export interface CreateAccountInput {
  account: string;
  password: string;
  name: string;
  role: UserRole;
  orgId: string;
  orgName: string;
  userAgent?: string;
}

export type CreateOutcome =
  | { ok: true; token: string; expiresAt: number; identity: Identity }
  | { ok: false; reason: 'account_taken' };

export interface AuthService {
  login(input: { account: string; password: string; userAgent?: string }): LoginOutcome;
  /** 统一身份认证登录：票据已在 oidc.ts 验签，这里只做「票据身份 → 本地账号 → 会话」的映射与签发 */
  loginExternal(input: { identity: ExternalIdentity; userAgent?: string }): LoginOutcome;
  /** 自助注册：规则校验在 auth/register.ts，这里只负责查重、散列口令、落库并直接签发会话 */
  createAccount(input: CreateAccountInput): CreateOutcome;
  /** 游客试用会话：只在内存里，签发即登录；登出/超时由 sweep 收掉 */
  guestLogin(input: { role: UserRole; userAgent?: string }): LoginOutcome;
  resolve(token: string): { identity: Identity; session: SessionRecord } | null;
  logout(token: string): { revoked: boolean; trialId?: string };
  revokeAll(userId: string, exceptToken?: string): number;
  sessionsOf(userId: string, currentToken?: string): Array<SessionRecord & { current: boolean }>;
  stats(): { users: number; sessions: number; locked: number; guests: number };
}

export interface AuthOptions {
  ttlMs?: number;
  maxSessionsPerUser?: number;
  lockAfter?: number;
  lockMs?: number;
  now?: () => number;
}

const DEFAULTS = { ttlMs: 12 * 3600 * 1000, maxSessionsPerUser: 5, lockAfter: 5, lockMs: 5 * 60 * 1000 };

function identityOf(user: StoredUser): Identity {
  return { userId: user.id, account: user.account, name: user.name, role: user.role, orgId: user.orgId, orgName: user.orgName, readOnly: user.readOnly === true };
}

export function createAuthService(store: AuthStore, opts: AuthOptions = {}): AuthService {
  const cfg = { ...DEFAULTS, ...opts };
  const now = cfg.now ?? (() => Date.now());
  // 游客会话独立存放：不进 auth.json、不占正式会话配额，服务重启即全部失效
  const guests = createGuestSessions({ now });

  const byAccount = (account: string): StoredUser | undefined =>
    store.state.users.find((u) => u.account === account.trim().toLowerCase());
  const byId = (id: string): StoredUser | undefined => store.state.users.find((u) => u.id === id);

  /** 过期会话顺手清理：不靠定时器，读写路径上都做，简单且不会漏 */
  function prune(): void {
    const t = now();
    const before = store.state.sessions.length;
    store.state.sessions = store.state.sessions.filter((s) => s.expiresAt > t);
    if (store.state.sessions.length !== before) store.save();
  }

  function createSession(user: StoredUser, userAgent: string, t: number): { token: string; expiresAt: number } {
    const token = newToken();
    const kept = store.state.sessions.filter((s) => s.userId === user.id);
    // 超出并发上限：先挤掉该账号最旧的会话，防止票据无限堆积
    if (kept.length >= cfg.maxSessionsPerUser) {
      const oldest = kept.slice().sort((a, b) => a.createdAt - b.createdAt)[0];
      store.state.sessions = store.state.sessions.filter((s) => s.tokenHash !== oldest?.tokenHash);
    }
    const session = {
      tokenHash: sha256(token), userId: user.id, createdAt: t,
      expiresAt: t + cfg.ttlMs, lastSeenAt: t, userAgent,
    };
    store.state.sessions.push(session);
    store.save();
    return { token, expiresAt: session.expiresAt };
  }

  return {
    login({ account, password, userAgent }) {
      prune();
      const t = now();
      const user = byAccount(account);
      if (!user) return { ok: false, reason: 'invalid_credentials' };
      if (user.status === 'disabled') return { ok: false, reason: 'disabled' };
      if (user.lockedUntil > t) return { ok: false, reason: 'locked', lockedUntil: user.lockedUntil };

      if (!verifyPassword(password, { salt: user.salt, hash: user.hash })) {
        user.failedAttempts += 1;
        if (user.failedAttempts >= cfg.lockAfter) {
          user.lockedUntil = t + cfg.lockMs;
          user.failedAttempts = 0;
          store.save();
          return { ok: false, reason: 'locked', lockedUntil: user.lockedUntil };
        }
        store.save();
        return { ok: false, reason: 'invalid_credentials' };
      }

      user.failedAttempts = 0;
      user.lockedUntil = 0;
      const { token, expiresAt } = createSession(user, userAgent ?? '', t);
      return { ok: true, token, expiresAt, identity: identityOf(user) };
    },

    loginExternal({ identity, userAgent }) {
      prune();
      const t = now();
      const account = identity.account.trim().toLowerCase();
      if (!account) return { ok: false, reason: 'invalid_credentials' };
      let user = byAccount(account);
      if (!user) {
        // 首次统一身份登录：按票据落一个本地账号。凭据置为不可用（随机 secret 的散列），
        // 这样这个账号只能走 IdP，不能被人用口令登录冒用。
        const secret = newToken();
        user = {
          id: 'u-ext-' + sha256(account).slice(0, 10),
          account, name: identity.name, role: identity.role,
          orgId: identity.orgId, orgName: identity.orgName,
          salt: sha256('ext:' + account).slice(0, 32),
          hash: sha256(secret + ':no-password'),
          status: 'active', failedAttempts: 0, lockedUntil: 0, updatedAt: t,
        };
        store.state.users.push(user);
      }
      // 老账号的角色以本地目录为准：IdP 只负责「你是谁」，权限仍由本校治理口径决定，避免票据自报提权
      if (user.status === 'disabled') return { ok: false, reason: 'disabled' };
      const { token, expiresAt } = createSession(user, userAgent ?? 'oidc', t);
      return { ok: true, token, expiresAt, identity: identityOf(user) };
    },

    resolve(token) {
      if (!token) return null;
      // 游客票先查：它们不在 users/sessions 里，混进正式会话表就等于给游客开了正式账号
      const guest = guests.resolve(token);
      if (guest) {
        return {
          identity: guest.identity,
          session: { createdAt: guest.expiresAt - 2 * 3600 * 1000, expiresAt: guest.expiresAt, lastSeenAt: now(), userAgent: guest.userAgent },
        };
      }
      prune();
      const t = now();
      const found = store.state.sessions.find((s) => s.tokenHash === sha256(token));
      if (!found || found.expiresAt <= t) return null;
      const user = byId(found.userId);
      // 账号被停用即会话失效：停用要立刻生效，不能等票据自然过期
      if (!user || user.status === 'disabled') {
        store.state.sessions = store.state.sessions.filter((s) => s.tokenHash !== found.tokenHash);
        store.save();
        return null;
      }
      // 滑动续期：距上次活跃超过 5 分钟才落库，避免每个请求都写文件
      if (t - found.lastSeenAt > 5 * 60 * 1000) {
        found.lastSeenAt = t;
        found.expiresAt = t + cfg.ttlMs;
        store.save();
      }
      return {
        identity: identityOf(user),
        session: { createdAt: found.createdAt, expiresAt: found.expiresAt, lastSeenAt: found.lastSeenAt, userAgent: found.userAgent },
      };
    },

    logout(token) {
      if (!token) return { revoked: false };
      const guest = guests.revoke(token);
      if (guest.revoked) return { revoked: true, trialId: guest.trialId };
      const hash = sha256(token);
      const before = store.state.sessions.length;
      store.state.sessions = store.state.sessions.filter((s) => s.tokenHash !== hash);
      if (store.state.sessions.length !== before) {
        store.save();
        return { revoked: true };
      }
      return { revoked: false };
    },

    sessionsOf(userId, currentToken) {
      prune();
      const t = now();
      const currentHash = currentToken ? sha256(currentToken) : '';
      return store.state.sessions
        .filter((s) => s.userId === userId && s.expiresAt > t)
        .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
        .map((s) => ({
          createdAt: s.createdAt, expiresAt: s.expiresAt, lastSeenAt: s.lastSeenAt,
          userAgent: s.userAgent, current: Boolean(currentHash) && s.tokenHash === currentHash,
        }));
    },

    /** 吊销本账号全部会话（可保留当前这一个）：改口令/怀疑票据泄漏时的收口动作 */
    revokeAll(userId, exceptToken) {
      const keep = exceptToken ? sha256(exceptToken) : '';
      const before = store.state.sessions.length;
      store.state.sessions = store.state.sessions.filter((s) => s.userId !== userId || (keep !== '' && s.tokenHash === keep));
      const revoked = before - store.state.sessions.length;
      if (revoked > 0) store.save();
      return revoked;
    },

    stats() {
      prune();
      const t = now();
      return {
        users: store.state.users.length,
        sessions: store.state.sessions.length,
        locked: store.state.users.filter((u) => u.lockedUntil > t).length,
        guests: guests.size(),
      };
    },

    createAccount({ account, password, name, role, orgId, orgName, userAgent }) {
      prune();
      const t = now();
      const user = addAccount(store, { account, password, name, role, orgId, orgName }, t);
      if (!user) return { ok: false, reason: 'account_taken' };
      const { token, expiresAt } = createSession(user, userAgent ?? '', t);
      return { ok: true, token, expiresAt, identity: identityOf(user) };
    },

    guestLogin({ role, userAgent }) {
      // 游客不做账号查重、不落库：说明白一点，它就是「一个临时身份 + 一个临时沙箱」
      const issued = guests.issue({ role, userAgent });
      return { ok: true, token: issued.token, expiresAt: issued.expiresAt, identity: issued.identity };
    },
  };
}