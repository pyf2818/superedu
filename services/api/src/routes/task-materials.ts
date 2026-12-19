/**
 * 关联资料（用户在输入框里挑中的知识库文件、资料库文件/文件夹）的入参校验。
 * 单独成文件是为了能脱离路由单测：正文进模型上下文，必须有天花板。
 */
import type { TaskMaterial } from '../../../../packages/sdk/src/index.ts';
import { asString } from '../http/respond.ts';

/** 一次最多几份、每份最多几个字、合计最多几个字 */
export const MATERIAL_MAX_COUNT = 8;
export const MATERIAL_MAX_CHARS = 12000;
export const MATERIAL_MAX_TOTAL = 40000;

/** 只收 name + text，超量就截断丢弃，绝不原样透传 */
export function asMaterials(value: unknown): TaskMaterial[] {
  if (!Array.isArray(value)) return [];
  const out: TaskMaterial[] = [];
  let total = 0;
  for (const item of value) {
    if (out.length >= MATERIAL_MAX_COUNT) break;
    const row = item as { name?: unknown; text?: unknown } | null;
    const name = asString(row?.name).replace(/\s+/g, ' ').trim().slice(0, 120);
    const text = asString(row?.text);
    if (!name || !text.trim()) continue;
    const clipped = text.slice(0, MATERIAL_MAX_CHARS);
    if (total + clipped.length > MATERIAL_MAX_TOTAL) break;
    total += clipped.length;
    out.push({ name, text: clipped });
  }
  return out;
}
