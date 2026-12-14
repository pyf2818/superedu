/** 对外链接：给库内文本类文件生成只读 token；二进制不出去，撤销/过期都有明确说法 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mutateIndex, readIndex } from './store.ts';
import { absOf, kindOf, parseId } from './items.ts';

export interface ShareView {
  token: string;
  id: string;
  name: string;
  createdAt: number;
  expiresAt: number;
  active: boolean;
}

export function createShare(root: string, id: string, expiresInDays = 0): { error: string; code?: string } | { token: string; expiresAt: number } {
  const parsed = parseId(id);
  if (!parsed || parsed.dir === 'trash') return { error: '只支持为库内文件创建链接', code: 'bad_id' };
  const abs = absOf(root, parsed.dir, parsed.name);
  if (!existsSync(abs)) return { error: '文件不存在：' + id, code: 'not_found' };
  if (kindOf(parsed.name) === 'binary') return { error: '二进制文件暂不支持对外链接（避免原始件被公开）', code: 'unsupported' };
  // token 必须是纯随机：早期用「文件名 + 时间」base64 后截断，同名文件会撞出同一个 token
  const token = randomBytes(16).toString('base64url');
  const expiresAt = expiresInDays > 0 ? Date.now() + expiresInDays * 86_400_000 : 0;
  mutateIndex(root, (index) => {
    index.shares.push({ token, id, name: parsed.name, createdAt: Date.now(), ...(expiresAt ? { expiresAt } : {}) });
  });
  return { token, expiresAt };
}

export function revokeShare(root: string, token: string): boolean {
  let ok = false;
  mutateIndex(root, (index) => {
    const hit = index.shares.find((s) => s.token === token && !s.revokedAt);
    if (hit) {
      hit.revokedAt = Date.now();
      ok = true;
    }
  });
  return ok;
}

export function listShares(root: string, id?: string): ShareView[] {
  const now = Date.now();
  return readIndex(root).shares
    .filter((s) => !id || s.id === id)
    .map((s) => ({
      token: s.token, id: s.id, name: s.name, createdAt: s.createdAt, expiresAt: s.expiresAt ?? 0,
      active: !s.revokedAt && (!s.expiresAt || s.expiresAt > now),
    }));
}

/** 只读读取：拿不到就说明原因（不存在/撤销/过期/原文件已回收），不返回 200 空壳 */
export function readShared(root: string, token: string): { error: string; code?: string } | { name: string; kind: string; text: string } {
  const now = Date.now();
  const share = readIndex(root).shares.find((s) => s.token === token);
  if (!share) return { error: '链接不存在或已被删除', code: 'not_found' };
  if (share.revokedAt) return { error: '链接已撤销', code: 'revoked' };
  if (share.expiresAt && share.expiresAt < now) return { error: '链接已过期', code: 'expired' };
  const parsed = parseId(share.id);
  if (!parsed || parsed.dir === 'trash') return { error: '原文件已移入回收站', code: 'gone' };
  const abs = absOf(root, parsed.dir, parsed.name);
  if (!existsSync(abs)) return { error: '原文件已不存在', code: 'gone' };
  const kind = kindOf(parsed.name);
  if (kind === 'binary') return { error: '二进制文件不通过链接分发', code: 'unsupported' };
  return { name: parsed.name, kind, text: readFileSync(abs, 'utf8') };
}