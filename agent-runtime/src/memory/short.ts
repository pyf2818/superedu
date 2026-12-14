/** 短期记忆：只在本次会话有效，按字符预算淘汰，钉住的条目不淘汰（用户显式要求记住的内容） */

export interface ShortItem {
  role: 'user' | 'assistant' | 'tool' | 'system';
  text: string;
  at: number;
  pinned?: boolean;
}

export interface ShortMemory {
  add(role: ShortItem['role'], text: string, opts?: { pinned?: boolean }): void;
  items(): ShortItem[];
  /** 供上下文注入的精简摘要：越新越靠后，超出预算从最旧的未钉住条目开始丢 */
  digest(maxChars?: number): string;
  size(): number;
  clear(): void;
}

export interface ShortMemoryOptions {
  maxItems?: number;
  maxChars?: number;
}

export function createShortMemory(options: ShortMemoryOptions = {}): ShortMemory {
  const maxItems = options.maxItems ?? 40;
  const maxChars = options.maxChars ?? 4000;
  const items: ShortItem[] = [];

  function chars(): number {
    return items.reduce((sum, item) => sum + item.text.length, 0);
  }

  function evict(): void {
    while (items.length > maxItems || chars() > maxChars) {
      const idx = items.findIndex((item) => !item.pinned);
      if (idx < 0) break;
      items.splice(idx, 1);
    }
  }

  return {
    add(role, text, opts) {
      const clean = (text ?? '').trim();
      if (!clean) return;
      items.push({ role, text: clean.slice(0, 1200), at: Date.now(), pinned: opts?.pinned });
      evict();
    },
    items: () => items.map((item) => ({ ...item })),
    digest(maxChars: number = 1500) {
      const lines = items.map((item) => '- ' + item.role + ': ' + item.text.replace(/\s+/g, ' '));
      let out = '';
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        const line = lines[i] as string;
        if (out.length + line.length + 1 > maxChars) break;
        out = line + '\n' + out;
      }
      return out.trim();
    },
    size: () => items.length,
    clear() {
      items.length = 0;
    },
  };
}