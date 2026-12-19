/**
 * 自定义专家团成员：按「账号」落盘（.data/experts/<userId>.json）。
 * 内置成员在 core/subagents.ts；这里只管用户自己新建的那几位——查看、修改、删除都在这份数据上做。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Capability } from '../models/provider.ts';

const LIMITS = { name: 30, role: 200, tools: 400, count: 24 } as const;
const CAPABILITIES = ['fast.chat', 'reasoning.long', 'doc.office', 'code.generation'] as const;

export interface ExpertSpec {
  id: string;
  name: string;
  role: string;
  capability: Capability;
  /** 工具白名单：逗号或换行分隔的输入，落盘前清洗为合法名列表 */
  tools: string[];
  /** 关联平台：teaching/office/competition/study/general */
  platform: string;
}

function expertDir(stateRoot: string, userId: string): string {
  return join(stateRoot, '.data', 'experts', userId.replace(/[^\w-]/g, '_') + '.json');
}

function cleanName(raw: unknown): string {
  // eslint-disable-next-line no-control-regex -- 控制字符本就该清洗，正则写得明明白白
  return String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, LIMITS.name);
}

function cleanTools(raw: unknown): string[] {
  return String(raw ?? '')
    .split(/[,\n，\s]+/)
    .map((t) => t.trim())
    .filter((t) => /^[\w.]{1,40}$/.test(t))
    .slice(0, 20);
}

function sanitize(raw: Partial<ExpertSpec>, id: string): ExpertSpec {
  const capability = CAPABILITIES.includes(raw.capability as typeof CAPABILITIES[number])
    ? (raw.capability as Capability)
    : 'reasoning.long';
  return {
    id,
    name: cleanName(raw.name) || '自定义专家',
    role: // eslint-disable-next-line no-control-regex -- 控制字符清洗
      String(raw.role ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, LIMITS.role),
    capability,
    tools: cleanTools(raw.tools),
    platform: ['teaching', 'office', 'competition', 'study', 'general'].includes(String(raw.platform)) ? String(raw.platform) : 'general',
  };
}

/** 读出该账号的全部自定义专家；文件损坏或不存在都按空处理 */
export function loadExperts(stateRoot: string, userId: string): ExpertSpec[] {
  try {
    const file = expertDir(stateRoot, userId);
    if (!existsSync(file)) return [];
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { experts?: Array<Partial<ExpertSpec>> };
    return (raw.experts ?? []).map((e, i) => sanitize(e, String(e.id ?? 'x-' + (i + 1)))).slice(0, LIMITS.count);
  } catch {
    return [];
  }
}

/** 整表保存（界面编辑后全量写回）；最多 LIMITS.count 位，超出截断 */
export function saveExperts(stateRoot: string, userId: string, list: Array<Partial<ExpertSpec>>): ExpertSpec[] {
  const cleaned = list.slice(0, LIMITS.count).map((e, i) => sanitize(e, String(e.id ?? 'x-' + (i + 1))));
  const file = expertDir(stateRoot, userId);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, JSON.stringify({ experts: cleaned }, null, 2));
  return cleaned;
}
