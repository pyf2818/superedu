/**
 * 本地代理的守卫：一次性 nonce、停止开关、频率上限、审计落盘。
 *
 * 为什么这些必须住在「执行侧」而不是只在服务端：
 * 服务端可以被绕过（有人直接 curl 本机端口），执行侧自己必须先拒绝一次「不合法的请求」。
 * nonce 只存内存：代理重启后旧 nonce 全部作废，宁可让服务端重新授权，也不接受可疑重放。
 */
import { appendFileSync, existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export interface GuardOptions {
  dataDir: string;
  now?: () => number;
  /** 每分钟最多执行多少个输入动作：防止脚本化连点把桌面搞失控 */
  maxPerMinute?: number;
}

export type GuardDenial = 'stopped' | 'rate_limited' | 'nonce_required' | 'nonce_expired' | 'nonce_reused';

export interface Guard {
  stopped(): boolean;
  stop(reason: string): void;
  resume(): void;
  /** 消费一个一次性 nonce：通过返回 null，拒绝返回原因 */
  consume(nonce: string, expiresAt: number): GuardDenial | null;
  audit(entry: Record<string, unknown>): void;
}

export function createGuard(opts: GuardOptions): Guard {
  const now = opts.now ?? Date.now;
  const maxPerMinute = opts.maxPerMinute ?? 30;
  const stopFile = join(opts.dataDir, 'STOP');
  const used = new Map<string, number>();
  const hits: number[] = [];
  let stopReason = '';
  mkdirSync(opts.dataDir, { recursive: true });

  function audit(entry: Record<string, unknown>): void {
    appendFileSync(join(opts.dataDir, 'audit.jsonl'), JSON.stringify({ at: new Date(now()).toISOString(), ...entry }) + '\n', 'utf8');
  }

  return {
    stopped: () => existsSync(stopFile),
    stop(reason) {
      stopReason = reason || '用户按下停止';
      writeFileSync(stopFile, JSON.stringify({ at: new Date(now()).toISOString(), reason: stopReason }), 'utf8');
      audit({ action: 'guard.stop', reason: stopReason });
    },
    resume() {
      rmSync(stopFile, { force: true });
      audit({ action: 'guard.resume' });
    },
    consume(nonce, expiresAt) {
      if (!nonce || typeof nonce !== 'string') return 'nonce_required';
      if (used.has(nonce)) return 'nonce_reused';
      if (!Number.isFinite(expiresAt) || expiresAt <= now()) return 'nonce_expired';
      const cutoff = now() - 60_000;
      while (hits.length && hits[0] < cutoff) hits.shift();
      if (hits.length >= maxPerMinute) return 'rate_limited';
      used.set(nonce, now());
      // 过期的 nonce 记录定期清理，避免长跑时内存一路涨
      for (const [key, at] of used) if (at < now() - 10 * 60_000) used.delete(key);
      hits.push(now());
      return null;
    },
    audit,
  };
}

export function maskToken(token: string): string {
  if (!token) return '';
  return token.slice(0, 4) + '***' + token.slice(-2);
}