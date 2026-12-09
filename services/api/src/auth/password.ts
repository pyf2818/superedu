/** 口令存储：scrypt 加盐散列 + 恒定时间比较；任何地方都不得落明文口令 */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const KEY_LEN = 64;

export interface PasswordHash {
  salt: string;
  hash: string;
}

export function hashPassword(password: string, salt = randomBytes(16).toString('hex')): PasswordHash {
  return { salt, hash: scryptSync(password, salt, KEY_LEN).toString('hex') };
}

/** 恒定时间比较：长度不等也走一次假比较，避免用返回耗时区分「口令错」与「账号不存在」 */
export function verifyPassword(password: string, stored: PasswordHash): boolean {
  const candidate = scryptSync(password, stored.salt, KEY_LEN);
  const expected = Buffer.from(stored.hash, 'hex');
  if (expected.length !== candidate.length) {
    timingSafeEqual(candidate, candidate);
    return false;
  }
  return timingSafeEqual(candidate, expected);
}

/** 会话票据只存散列：库被读走也无法直接冒用 */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** 票据本体：32 字节随机 + 前缀，便于在日志/抓包里一眼认出是会话票据 */
export function newToken(): string {
  return 'sds_' + randomBytes(32).toString('base64url');
}