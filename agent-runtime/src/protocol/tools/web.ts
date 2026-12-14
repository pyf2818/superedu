/** WebFetch / WebSearch：外部信息入口。抓取是只读、限时、去脚本的；检索必须真有通道，没有就明确报未配置 */
import type { JsonSchema, ProtocolContext, Tool } from '../types.ts';
import { buildTool } from '../types.ts';

const FETCH_TIMEOUT = 15_000;

function plainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const WebFetchSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['url', 'prompt'],
  properties: {
    url: { type: 'string', format: 'url', description: '要抓取的网址' },
    prompt: { type: 'string', description: '希望从内容里取什么（由调用方模型按此加工）' },
  },
};

export const webFetchTool: Tool<JsonSchema> = buildTool({
  name: 'WebFetch',
  searchHint: 'fetch and extract content from a URL',
  inputSchema: WebFetchSchema,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  isOpenWorld: () => true,
  shouldDefer: true,
  description: () => '抓取网页并抽取正文文本',
  async prompt() {
    return '只做「取回并清洗正文」，语义抽取由你按 prompt 自行完成；非 http/https 一律拒绝。';
  },
  async call(args, ctx) {
    const url = String(args.url);
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
    const signal = ctx.deps.signal ?? controller.signal;
    try {
      const res = await fetch(url, { signal, redirect: 'follow' });
      const body = await res.text();
      const text = plainText(body).slice(0, 60_000);
      return {
        data: {
          bytes: Buffer.byteLength(body, 'utf8'),
          code: res.status,
          codeText: res.statusText || String(res.status),
          result: text,
          durationMs: Date.now() - started,
          url,
          prompt: String(args.prompt),
        },
      };
    } finally {
      clearTimeout(timer);
    }
  },
  getToolUseSummary(input) {
    return typeof input.url === 'string' ? 'Fetching ' + input.url.slice(0, 60) : null;
  },
  toAutoClassifierInput(input) {
    try {
      return 'domain:' + new URL(String(input.url)).hostname;
    } catch {
      return String(input.url ?? '');
    }
  },
});

export const WebSearchSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['query'],
  properties: {
    query: { type: 'string', minLength: 2, description: '检索词' },
    allowed_domains: { type: 'array', items: { type: 'string' }, description: '只保留这些域名' },
    blocked_domains: { type: 'array', items: { type: 'string' }, description: '排除这些域名' },
  },
};

interface SearchEndpointHit {
  title?: string;
  url?: string;
  link?: string;
}

/** 检索通道：优先注入实现，其次读 SUPEREDU_SEARCH_URL（POST {query,count} → 数组或 {results:[]}） */
async function searchViaEndpoint(query: string, limit: number): Promise<Array<{ title: string; url: string }>> {
  const endpoint = process.env.SUPEREDU_SEARCH_URL;
  if (!endpoint) throw new Error('检索通道未配置：请在 deps.search 注入实现，或设置 SUPEREDU_SEARCH_URL');
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(process.env.SUPEREDU_SEARCH_TOKEN ? { authorization: 'Bearer ' + process.env.SUPEREDU_SEARCH_TOKEN } : {}) },
    body: JSON.stringify({ query, count: limit }),
  });
  if (!res.ok) throw new Error('检索接口返回 HTTP ' + res.status);
  const payload = (await res.json()) as SearchEndpointHit[] | { results?: SearchEndpointHit[] };
  const rows = Array.isArray(payload) ? payload : payload.results ?? [];
  return rows
    .map((row) => ({ title: String(row.title ?? row.link ?? ''), url: String(row.url ?? row.link ?? '') }))
    .filter((row) => row.url);
}

export const webSearchTool: Tool<JsonSchema> = buildTool({
  name: 'WebSearch',
  searchHint: 'search the web for current information',
  inputSchema: WebSearchSchema,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  isOpenWorld: () => true,
  shouldDefer: true,
  description: () => '联网检索并返回标题与链接',
  async prompt() {
    return '只用检索拿候选来源，具体内容再用 WebFetch 取原文；没有配置检索通道时本工具会明确失败。';
  },
  async call(args, ctx) {
    const started = Date.now();
    const limit = 8;
    const query = String(args.query);
    const rows = ctx.deps.search
      ? await ctx.deps.search({ query, allowed: args.allowed_domains as string[] | undefined, blocked: args.blocked_domains as string[] | undefined, limit })
      : await searchViaEndpoint(query, limit);
    const allowed = (args.allowed_domains as string[] | undefined) ?? [];
    const blocked = (args.blocked_domains as string[] | undefined) ?? [];
    const filtered = rows.filter((hit) => {
      const host = (() => {
        try {
          return new URL(hit.url).hostname;
        } catch {
          return '';
        }
      })();
      if (allowed.length && !allowed.some((d) => host.endsWith(d))) return false;
      if (blocked.some((d) => host.endsWith(d))) return false;
      return true;
    });
    return {
      data: {
        query,
        results: filtered.length ? [{ content: filtered }] : ['未检索到结果，可换关键词再试'],
        durationSeconds: Math.round((Date.now() - started) / 100) / 10,
      },
    };
  },
  getToolUseSummary(input) {
    return typeof input.query === 'string' ? 'Searching ' + input.query : null;
  },
});

export function searchConfigured(ctx: ProtocolContext): boolean {
  return Boolean(ctx.deps.search ?? process.env.SUPEREDU_SEARCH_URL);
}