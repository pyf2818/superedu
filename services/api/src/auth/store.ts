/** 认证状态：落 .data/auth.json —— 账号（散列口令）与会话（散列票据），不落明文、不落模型上下文 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { SEED_USERS } from './users.ts';
import type { UserRole } from '../../../../packages/sdk/src/index.ts';

export type UserStatus = 'active' | 'disabled';

export interface StoredUser {
  id: string;
  account: string;
  name: string;
  role: UserRole;
  orgId: string;
  orgName: string;
  salt: string;
  hash: string;
  status: UserStatus;
  /** 只读账号：登录后可浏览，写操作由统一入口拒绝 */
  readOnly?: boolean;
  failedAttempts: number;
  lockedUntil: number;
  updatedAt: number;
}

export interface StoredSession {
  tokenHash: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  userAgent: string;
}

export interface AuthState {
  version: number;
  users: StoredUser[];
  sessions: StoredSession[];
}

export interface AuthStore {
  state: AuthState;
  save(): void;
}

function seedState(): AuthState {
  const now = Date.now();
  return {
    version: 1,
    users: SEED_USERS.map((u) => {
      const { salt, hash } = u.credential;
      return {
        id: u.id,
        account: u.account,
        name: u.name,
        role: u.role,
        orgId: u.orgId,
        orgName: u.orgName,
        salt,
        hash,
        status: 'active' as UserStatus,
        readOnly: u.readOnly === true,
        failedAttempts: 0,
        lockedUntil: 0,
        updatedAt: now,
      };
    }),
    sessions: [],
  };
}

function load(file: string): AuthState {
  if (!existsSync(file)) return seedState();
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<AuthState>;
    if (!Array.isArray(parsed.users) || !parsed.users.length) return seedState();
    return {
      version: parsed.version ?? 1,
      users: parsed.users,
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
    };
  } catch {
    return seedState();
  }
}

export function createAuthStore(file: string): AuthStore {
  const state = load(file);
  // 账号目录随版本扩容时补齐缺失账号（不动既有口令与锁定状态），与题库 mergeSeedContent 同一套思路
  for (const seed of SEED_USERS) {
    const existing = state.users.find((u) => u.id === seed.id);
    // 只读标记以种子为准：老 auth.json 里的游客账号也要被收成只读，不能因为"已存在"就漏掉
    if (existing) {
      existing.readOnly = seed.readOnly === true;
      continue;
    }
    const { salt, hash } = seed.credential;
    state.users.push({
      id: seed.id, account: seed.account, name: seed.name, role: seed.role,
      orgId: seed.orgId, orgName: seed.orgName, salt, hash,
      status: 'active', readOnly: seed.readOnly === true, failedAttempts: 0, lockedUntil: 0, updatedAt: Date.now(),
    });
  }
  return {
    state,
    save() {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(state, null, 2), 'utf8');
    },
  };
}