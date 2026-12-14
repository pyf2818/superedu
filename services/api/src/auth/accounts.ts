/**
 * 账号落库的唯一入口：查重 + 散列口令 + 写入用户目录。
 * 从 service 里拆出来的原因：会话签发与账号创建是两件事，混在一个文件里会让 service 越过体积红线。
 */
import { hashPassword, sha256 } from './password.ts';
import type { AuthStore, StoredUser } from './store.ts';
import type { UserRole } from '../../../../packages/sdk/src/index.ts';

export interface NewAccount {
  account: string;
  password: string;
  name: string;
  role: UserRole;
  orgId: string;
  orgName: string;
}

/** 返回 null 表示账号已被占用（大小写不敏感） */
export function addAccount(store: AuthStore, input: NewAccount, now = Date.now()): StoredUser | null {
  const key = input.account.trim().toLowerCase();
  if (store.state.users.some((u) => u.account === key)) return null;
  const { salt, hash } = hashPassword(input.password);
  const user: StoredUser = {
    id: 'u-reg-' + sha256(key).slice(0, 10),
    account: key,
    name: input.name.trim(),
    role: input.role,
    orgId: input.orgId,
    orgName: input.orgName,
    salt,
    hash,
    status: 'active',
    readOnly: false,
    failedAttempts: 0,
    lockedUntil: 0,
    updatedAt: now,
  };
  store.state.users.push(user);
  store.save();
  return user;
}