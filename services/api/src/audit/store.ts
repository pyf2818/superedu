/**
 * 审计日志：JSONL 追加写，只记事实（谁、何时、对什么、做了什么、结果如何）。
 * 两条硬规矩：
 *  1. 写入前做字段脱敏，密钥类字段一律不入库（审计日志本身不能成为泄密源）；
 *  2. 只追加、不修改、不删除；查询侧只读。
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type AuditOutcome = 'ok' | 'denied' | 'error';

export interface AuditActor { id: string; role: string; name?: string }

export interface AuditRecord {
  at: number;
  actor: AuditActor;
  action: string;
  target?: string;
  outcome: AuditOutcome;
  detail?: Record<string, unknown>;
}

export interface AuditQuery {
  since?: number;
  until?: number;
  action?: string;
  outcome?: AuditOutcome;
  actorId?: string;
  limit?: number;
}

export interface AuditStats {
  total: number;
  days: number;
  byAction: { action: string; count: number }[];
  byOutcome: { outcome: string; count: number }[];
  denied: number;
}

export interface AuditStore {
  record(input: Omit<AuditRecord, 'at'> & { at?: number }): AuditRecord;
  list(query?: AuditQuery): AuditRecord[];
  stats(days: number, now?: number): AuditStats;
}

const SECRET_KEY = /(key|token|secret|password|credential)/i;
const MAX_LIST = 500;

/** 递归脱敏：审计要记「做了什么」，不需要记「用什么密钥做的」 */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[deep]';
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => redact(item, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY.test(k) ? '[redacted]' : redact(v, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string') return value.length > 500 ? value.slice(0, 500) + '…' : value;
  return value;
}

export function createAuditStore(dataDir: string): AuditStore {
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, 'audit.jsonl');

  function readAll(): AuditRecord[] {
    if (!existsSync(file)) return [];
    let raw = '';
    try {
      raw = readFileSync(file, 'utf8');
    } catch {
      return [];
    }
    const out: AuditRecord[] = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        out.push(JSON.parse(line) as AuditRecord);
      } catch {
        /* 坏行跳过，不影响其余记录 */
      }
    }
    return out;
  }

  return {
    record(input) {
      const entry: AuditRecord = {
        at: input.at ?? Date.now(),
        actor: input.actor,
        action: input.action,
        outcome: input.outcome,
        ...(input.target ? { target: input.target } : {}),
        ...(input.detail ? { detail: redact(input.detail) as Record<string, unknown> } : {}),
      };
      appendFileSync(file, JSON.stringify(entry) + '\n', 'utf8');
      return entry;
    },
    list(query = {}) {
      const limit = Math.min(query.limit ?? 100, MAX_LIST);
      return readAll()
        .filter((r) =>
          (!query.since || r.at >= query.since)
          && (!query.until || r.at <= query.until)
          && (!query.action || r.action === query.action)
          && (!query.outcome || r.outcome === query.outcome)
          && (!query.actorId || r.actor.id === query.actorId))
        .sort((a, b) => b.at - a.at)
        .slice(0, limit);
    },
    stats(days, now = Date.now()) {
      const since = now - days * 86400000;
      const window = readAll().filter((r) => r.at >= since);
      const byAction = new Map<string, number>();
      const byOutcome = new Map<string, number>();
      for (const r of window) {
        byAction.set(r.action, (byAction.get(r.action) ?? 0) + 1);
        byOutcome.set(r.outcome, (byOutcome.get(r.outcome) ?? 0) + 1);
      }
      return {
        total: window.length,
        days,
        byAction: [...byAction.entries()].map(([action, count]) => ({ action, count })).sort((a, b) => b.count - a.count),
        byOutcome: [...byOutcome.entries()].map(([outcome, count]) => ({ outcome, count })).sort((a, b) => b.count - a.count),
        denied: byOutcome.get('denied') ?? 0,
      };
    },
  };
}