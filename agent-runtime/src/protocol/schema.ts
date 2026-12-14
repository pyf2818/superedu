/**
 * JSON Schema 子集校验器：协议层不引 zod，只保留真实工具用得到的约束。
 * 「校验失败」必须能说清哪个字段错了——模型据此自我修正，而不是换一个错误参数再撞一次。
 */
import type { JsonSchema } from './types.ts';

export interface SchemaError {
  path: string;
  message: string;
}

export interface Validated {
  ok: boolean;
  value: Record<string, unknown>;
  errors: SchemaError[];
}

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
}

function matchesType(value: unknown, type: string): boolean {
  const actual = typeOf(value);
  if (type === 'number') return actual === 'number' || actual === 'integer';
  if (type === 'integer') return actual === 'integer';
  return actual === type;
}

function checkNode(schema: JsonSchema, value: unknown, path: string, errors: SchemaError[]): void {
  if (schema.oneOf) {
    const hits = schema.oneOf.filter((sub) => collect(sub, value, path).length === 0).length;
    if (hits !== 1) errors.push({ path, message: '必须且只能匹配一种结构，实际匹配 ' + hits + ' 种' });
    return;
  }
  if (schema.anyOf) {
    const hits = schema.anyOf.some((sub) => collect(sub, value, path).length === 0);
    if (!hits) errors.push({ path, message: '不匹配任何允许的结构' });
    return;
  }
  if (schema.type && !matchesType(value, schema.type)) {
    errors.push({ path, message: '应为 ' + schema.type + '，实际 ' + typeOf(value) });
    return;
  }
  if (schema.const !== undefined && value !== schema.const) {
    errors.push({ path, message: '应为固定值 ' + JSON.stringify(schema.const) });
  }
  if (schema.enum && !schema.enum.includes(String(value))) {
    errors.push({ path, message: '取值范围 ' + schema.enum.join('|') + '，实际 ' + JSON.stringify(value) });
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push({ path, message: '至少 ' + schema.minLength + ' 个字符' });
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push({ path, message: '不符合格式 ' + schema.pattern });
    if (schema.format === 'url' && !/^https?:\/\/\S+$/i.test(value)) errors.push({ path, message: '必须是 http/https 网址' });
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push({ path, message: '不得小于 ' + schema.minimum });
    if (schema.maximum !== undefined && value > schema.maximum) errors.push({ path, message: '不得大于 ' + schema.maximum });
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push({ path, message: '至少 ' + schema.minItems + ' 项' });
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push({ path, message: '最多 ' + schema.maxItems + ' 项' });
    if (schema.items) value.forEach((item, i) => checkNode(schema.items as JsonSchema, item, path + '[' + i + ']', errors));
  }
  if (schema.type === 'object' && value && typeof value === 'object') {
    const row = value as Record<string, unknown>;
    for (const key of schema.required ?? []) {
      if (row[key] === undefined || row[key] === null) errors.push({ path: path + '.' + key, message: '缺少必填字段' });
    }
    for (const [key, sub] of Object.entries(schema.properties ?? {})) {
      if (row[key] !== undefined && row[key] !== null) checkNode(sub, row[key], path + '.' + key, errors);
      else if (sub.default !== undefined) row[key] = sub.default;
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(row)) {
        if (!(key in (schema.properties ?? {}))) errors.push({ path: path + '.' + key, message: '不允许的字段' });
      }
    }
  }
}

function collect(schema: JsonSchema, value: unknown, path: string): SchemaError[] {
  const errors: SchemaError[] = [];
  checkNode(schema, value, path, errors);
  return errors;
}

/** 校验并把 schema 默认值补进参数副本（不改调用方对象） */
export function validateInput(schema: JsonSchema, args: Record<string, unknown>): Validated {
  const copy: Record<string, unknown> = { ...args };
  const errors: SchemaError[] = [];
  checkNode(schema, copy, '$', errors);
  return { ok: errors.length === 0, value: copy, errors };
}

export function schemaErrorText(errors: SchemaError[]): string {
  return errors.slice(0, 6).map((e) => e.path + ' ' + e.message).join('；');
}

/** 供旧内核 prompt 使用的参数说明：{ 字段: {type, description, required} } */
export function promptParameters(schema: JsonSchema): Record<string, { type: 'string' | 'number' | 'boolean'; description: string; required?: boolean }> {
  const out: Record<string, { type: 'string' | 'number' | 'boolean'; description: string; required?: boolean }> = {};
  const required = new Set(schema.required ?? []);
  for (const [key, sub] of Object.entries(schema.properties ?? {})) {
    const raw = sub.type ?? 'string';
    const type: 'string' | 'number' | 'boolean' = raw === 'number' || raw === 'integer' ? 'number' : raw === 'boolean' ? 'boolean' : 'string';
    out[key] = { type, description: sub.description ?? key, required: required.has(key) };
  }
  return out;
}

/** schema → 模型可见的 JSON 字符串（用于 tools 声明） */
export function schemaJson(schema: JsonSchema): string {
  return JSON.stringify(schema);
}

/** 结果摘要：给旧内核的 digest 与前端轨迹用，取最有信息量的字段 */
export function summarize(data: unknown, limit = 160): string {
  if (typeof data === 'string') return data.slice(0, limit);
  if (data && typeof data === 'object') {
    const row = data as Record<string, unknown>;
    for (const key of ['digest', 'message', 'result', 'content', 'output', 'stdout', 'text']) {
      const v = row[key];
      if (typeof v === 'string' && v.trim()) return v.replace(/\s+/g, ' ').slice(0, limit);
    }
    try {
      return JSON.stringify(data).slice(0, limit);
    } catch {
      return '结果不可序列化';
    }
  }
  return String(data).slice(0, limit);
}