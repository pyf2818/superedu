/**
 * 学校自建站点规则：通道白名单里「内置候选」之外的部分只允许学校管理员添加，
 * 且必须先过格式校验（域名、端口、路径前缀），避免把通配或带账号密码的地址写进白名单。
 */
import { basename } from 'node:path';
import type { BrowserSiteRule } from '../../../../packages/sdk/src/index.ts';
import { BUILTIN_SITES, loadSchoolSites, saveSchoolSites } from '../../../../agent-runtime/src/index.ts';

export const HOST_PATTERN = /^[a-z0-9.-]+$/;

export type SiteWriteResult = { ok: true; rule: BrowserSiteRule } | { ok: false; error: string; message: string };

function normalizePathPrefix(raw: string): { ok: true; value: string | undefined } | { ok: false; message: string } {
  const value = raw.trim();
  if (!value) return { ok: true, value: undefined };
  if (!value.startsWith('/') || value.includes(' ')) return { ok: false, message: '路径前缀必须以 / 开头且不含空格' };
  return { ok: true, value };
}

/** 新增一条学校规则：同域名同路径前缀不允许重复，端口必须是 1-65535 的整数 */
export function addSchoolSite(root: string, input: { id?: string; label?: string; host?: string; port?: unknown; pathPrefix?: string; note?: string }): SiteWriteResult {
  const host = String(input.host ?? '').trim().toLowerCase();
  if (!host) return { ok: false, error: 'host_required', message: '必须给出域名 host（例如 jwc.example.edu.cn）' };
  if (!HOST_PATTERN.test(host)) return { ok: false, error: 'host_invalid', message: '域名只能包含小写字母、数字、点与连字符，且不要写协议或路径' };
  const pathPrefix = normalizePathPrefix(String(input.pathPrefix ?? ''));
  if (!pathPrefix.ok) return { ok: false, error: 'path_invalid', message: pathPrefix.message };
  const portRaw = input.port;
  let port: number | undefined;
  if (portRaw !== undefined && portRaw !== null && String(portRaw).trim() !== '') {
    const parsed = Number(portRaw);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) return { ok: false, error: 'port_invalid', message: '端口必须是 1-65535 的整数' };
    port = parsed;
  }
  const id = String(input.id ?? '').trim() || 'school-' + host.replace(/\./g, '-') + (port ? '-' + port : '') + (pathPrefix.value ? pathPrefix.value.replace(/\//g, '-') : '');
  if (!/^[a-z0-9-]{3,40}$/.test(id)) return { ok: false, error: 'id_invalid', message: '规则标识只能是 3-40 位小写字母、数字与连字符' };
  if (BUILTIN_SITES.some((s) => s.id === id)) return { ok: false, error: 'id_taken', message: '规则标识与内置规则冲突：' + id };

  const existing = loadSchoolSites(root);
  if (existing.some((s) => s.host === host && s.port === port && s.pathPrefix === pathPrefix.value)) {
    return { ok: false, error: 'duplicated', message: '同域名、同端口、同路径前缀的规则已存在' };
  }
  const rule: BrowserSiteRule = {
    id, label: String(input.label ?? '').trim() || host, host, port,
    pathPrefix: pathPrefix.value, note: String(input.note ?? '').trim() || '学校自建规则', source: 'school',
  };
  saveSchoolSites(root, [...existing, rule]);
  return { ok: true, rule };
}

/** 删除学校规则：内置规则不允许删，避免把通道退回「什么都放行」或「什么都拦」。 */
export function removeSchoolSite(root: string, id: string): { ok: boolean; message: string } {
  const target = basename(id);
  const existing = loadSchoolSites(root);
  if (!existing.some((s) => s.id === target)) return { ok: false, message: '没有这条学校规则：' + target };
  saveSchoolSites(root, existing.filter((s) => s.id !== target));
  return { ok: true, message: '已删除学校规则 ' + target };
}

/** 合并视图：内置 + 学校，并把「谁加进来的」标出来，前端据此区分候选与自建 */
export function listSites(root: string): BrowserSiteRule[] {
  return [
    ...BUILTIN_SITES.map((s) => ({ ...s })),
    ...loadSchoolSites(root).map((s) => ({ ...s, source: 'school' as const })),
  ];
}