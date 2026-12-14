/** 长期记忆：落盘 JSONL、按 key 去重、按词面相关性检索（不编造语义相似度，命中就是命中） */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MemoryKind, MemoryRecord } from './types.ts';

const SECRET = /(sk-[A-Za-z0-9_-]{6,}|Bearer\s+[A-Za-z0-9._-]{6,}|password\s*[:=]\s*\S+)/g;

export function redact(text: string): string {
  return text.replace(SECRET, '[已脱敏]');
}

/** 中英混合分词：中文按二元组，英文按词；查询与文本用同一套，避免「看起来能搜其实搜不到」 */
export function tokens(text: string): string[] {
  const lower = text.toLowerCase();
  const out = new Set<string>();
  for (const word of lower.match(/[a-z0-9_]{2,}/g) ?? []) out.add(word);
  const cjk = lower.match(/[\u4e00-\u9fa5]+/g) ?? [];
  for (const run of cjk) {
    out.add(run);
    for (let i = 0; i + 1 < run.length; i += 1) out.add(run.slice(i, i + 2));
  }
  return [...out];
}

export interface LongMemory {
  save(input: { text: string; kind?: MemoryKind; key?: string; tags?: string[]; source?: string }): MemoryRecord;
  search(query: string, limit?: number): MemoryRecord[];
  forget(idOrKey: string): boolean;
  all(): MemoryRecord[];
  stats(): { facts: number };
}

export function createLongMemory(dir: string): LongMemory {
  const file = join(dir, 'long.jsonl');
  const records = new Map<string, MemoryRecord>();
  let seq = 0;

  function load(): void {
    if (!existsSync(file)) return;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const row = JSON.parse(line) as MemoryRecord & { deleted?: boolean };
        if (!row || !row.key) continue;
        // 删除用墓碑行表达（JSONL 只追加），下次加载时不再复活
        if ((row as { deleted?: boolean }).deleted) records.delete(row.key);
        else records.set(row.key, row as MemoryRecord);
      } catch {
        // 坏行跳过：一条脏数据不该让整个记忆库读不出来
      }
    }
  }
  load();

  function persist(record: MemoryRecord): void {
    mkdirSync(dir, { recursive: true });
    appendFileSync(file, JSON.stringify(record) + '\n', 'utf8');
  }

  return {
    save(input) {
      const text = redact(String(input.text ?? '').trim());
      if (!text) throw new Error('记忆内容为空');
      const key = String(input.key ?? '').trim() || 'k-' + tokens(text).slice(0, 4).join('-') + '-' + text.length;
      const prev = records.get(key);
      seq += 1;
      const record: MemoryRecord = {
        id: prev?.id ?? 'm-' + Date.now().toString(36) + '-' + seq,
        kind: input.kind ?? 'fact',
        key,
        text: text.slice(0, 2000),
        tags: (input.tags ?? []).map((tag) => redact(tag)).slice(0, 8),
        hits: prev?.hits ?? 0,
        createdAt: prev?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
        source: input.source,
      };
      records.set(key, record);
      persist(record);
      return { ...record };
    },
    search(query, limit = 5) {
      const terms = tokens(query);
      if (!terms.length) return [];
      const now = Date.now();
      const scored = [...records.values()].map((record) => {
        const inKey = tokens(record.key + ' ' + record.tags.join(' '));
        const inText = tokens(record.text);
        let score = 0;
        for (const term of terms) {
          if (inKey.includes(term)) score += 3;
          if (inText.includes(term)) score += 1;
        }
        if (!score) return { record, score: 0 };
        const ageDays = (now - record.updatedAt) / 86_400_000;
        return { record, score: score + Math.min(record.hits, 5) * 0.2 + Math.max(0, 1 - ageDays / 30) * 0.5 };
      });
      return scored
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map((item) => {
          const hit = { ...item.record, hits: item.record.hits + 1 };
          records.set(hit.key, hit);
          return hit;
        });
    },
    forget(idOrKey) {
      for (const [key, record] of records) {
        if (record.id === idOrKey || key === idOrKey) {
          records.delete(key);
          mkdirSync(dir, { recursive: true });
          appendFileSync(file, JSON.stringify({ key, deleted: true, at: Date.now() }) + '\n', 'utf8');
          return true;
        }
      }
      return false;
    },
    all: () => [...records.values()].sort((a, b) => b.updatedAt - a.updatedAt),
    stats: () => ({ facts: records.size }),
  };
}