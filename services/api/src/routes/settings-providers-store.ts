/**
 * 模型供应商的存储与探测：一个供应商 = 一套 baseUrl + 一把密钥 + 它拉回来的模型清单。
 * 密钥只上行、只掩码下行，落盘进 secrets.json（键名带 provider id，互不覆盖）。
 * 「拉取模型」「测试连通」都真发请求，失败把服务商原话带回，不写假成功。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ModelPref } from '../../../../packages/sdk/src/index.ts';
import { requestBaseUrl } from '../../../../agent-runtime/src/models/openai-compat.ts';
import { mask, prefsDir, readSecrets } from './settings-prefs.ts';
import { probeModel } from './settings-probe.ts';
import { checkProbeUrl } from './settings-url-guard.ts';

export const PULL_TIMEOUT_MS = 8000;
export const MAX_MODELS = 200;

export type ProviderKind = 'openai-compat' | 'ollama' | 'custom';

/**
 * 模型能力位：一个供应商下的模型按用途分类，不再另开一套「生图模型」配置。
 * chat=对话与推理；image=出图；embedding=向量化（检索用）。
 */
export type ModelCapabilityKind = 'chat' | 'image' | 'embedding';

export const MODEL_CAPABILITIES: ModelCapabilityKind[] = ['chat', 'image', 'embedding'];

export const MODEL_CAPABILITY_LABELS: Record<ModelCapabilityKind, string> = {
  chat: '对话',
  image: '生图',
  embedding: '向量',
};

/** 外部输入与历史数据都可能缺这个字段：认不出的一律按对话处理，不猜成生图 */
export function modelCapabilityOf(raw: unknown): ModelCapabilityKind {
  return raw === 'image' || raw === 'embedding' ? raw : 'chat';
}

export interface ProviderModel {
  id: string;
  label: string;
  contextLength?: number;
  enabled: boolean;
  capability: ModelCapabilityKind;
}

export interface ProviderStatus {
  state: 'ok' | 'failed' | 'skipped';
  detail: string;
  latencyMs?: number;
  at: string;
}

export interface ProviderRecord {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  enabled: boolean;
  models: ProviderModel[];
  status?: ProviderStatus;
  lastPullAt?: string;
  createdAt: string;
}

export type PullResult =
  | { ok: true; models: ProviderModel[] }
  | { ok: false; message: string; latencyMs: number };

function fileOf(root: string, userId: string): string {
  return join(prefsDir(root), userId + '.providers.json');
}

export function readProviders(root: string, userId: string): ProviderRecord[] {
  const file = fileOf(root, userId);
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { items?: ProviderRecord[] };
    const items = Array.isArray(parsed.items) ? parsed.items : [];
    // 历史文件没有能力位字段：读的时候补齐，避免每个调用点自己判空
    return items.map((item) => ({
      ...item,
      models: Array.isArray(item.models)
        ? item.models.map((m) => ({ ...m, capability: modelCapabilityOf(m.capability) }))
        : [],
    }));
  } catch {
    return [];
  }
}

export function writeProviders(root: string, userId: string, items: ProviderRecord[]): void {
  writeFileSync(fileOf(root, userId), JSON.stringify({ items }, null, 2), 'utf8');
}

export function providerSecretKey(userId: string, providerId: string): string {
  return userId + ':provider:' + providerId;
}

export function providerKeyOf(root: string, userId: string, providerId: string): string {
  return readSecrets(root)[providerSecretKey(userId, providerId)] ?? '';
}

/** 对外视图：密钥只给掩码；模型清单原样带出 */
export function providerView(record: ProviderRecord, root: string, userId: string): ProviderRecord & { hasKey: boolean; keyMasked: string } {
  const key = providerKeyOf(root, userId, record.id);
  return { ...record, hasKey: Boolean(key), keyMasked: key ? mask(key) : '' };
}

export function newProviderId(): string {
  return 'pv-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
}

export function providerKindOf(raw: string): ProviderKind {
  if (raw === 'ollama') return 'ollama';
  if (raw === 'custom') return 'custom';
  return 'openai-compat';
}

/** 供应商类型 → 偏好里的 provider 名，运行时装配按这个名字选择适配器 */
export function pickProviderOf(kind: ProviderKind): ModelPref['provider'] {
  if (kind === 'ollama') return 'ollama';
  if (kind === 'custom') return 'openai-compat';
  return 'openai-compat';
}

/** 归一化 baseUrl：去掉尾部斜杠，缺协议就补，避免拼出怪地址 */
export function normalizeBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const isLocal = /^(localhost|127\.|0\.0\.0\.0|\[?::1\]?|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(trimmed);
  return (isLocal ? 'http://' : 'https://') + trimmed;
}

/** 0.0.0.0 是监听地址而非目标：桌面本机模型改走回环。实现只有运行时那一份，拉取/探针/推理口径一致 */
export function requestBase(baseUrl: string): string {
  return requestBaseUrl(baseUrl);
}

interface RawModel {
  id?: string;
  name?: string;
  model?: string;
  context_length?: number;
  context_window?: number;
}

/** 单个模型项归一化：服务商字段名各家不同，取不到 id 就跳过，不编造模型 */
function toModel(item: unknown): ProviderModel | null {
  const obj = item as RawModel;
  // 远端清单是外部输入：去掉控制字符、限 120 字，防止恶意 provider 塞超长/怪字符进 .providers.json 再回显给每个 API 响应
  // eslint-disable-next-line no-control-regex -- 有意过滤控制字符
  const id = String(obj.id ?? obj.name ?? obj.model ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
  if (!id) return null;
  const context = obj.context_length ?? obj.context_window;
  const hasContext = typeof context === 'number' && Number.isFinite(context);
  return { id, label: id, ...(hasContext ? { contextLength: context } : {}), enabled: true, capability: 'chat' };
}

async function attemptPull(url: string, headers: Record<string, string>, signal: AbortSignal): Promise<PullResult> {
  const blocked = await checkProbeUrl(url, { desktop: process.env.SUPEREDU_DESKTOP === '1' });
  if (blocked) return { ok: false, message: blocked, latencyMs: 0 };
  const target = process.env.SUPEREDU_DESKTOP === '1' ? requestBase(url) : url;
  const t0 = Date.now();
  const res = await fetch(target, { headers, signal, redirect: 'manual' });
  if (res.status >= 300 && res.status < 400) {
    return { ok: false, message: '接口不允许重定向（HTTP ' + res.status + '）', latencyMs: Date.now() - t0 };
  }
  if (!res.ok) {
    return { ok: false, message: 'HTTP ' + res.status + '（' + url + '）', latencyMs: Date.now() - t0 };
  }
  const body = (await res.json()) as { data?: unknown; models?: unknown };
  const list = Array.isArray(body.data) ? body.data : Array.isArray(body.models) ? body.models : [];
  const models = list
    .map(toModel)
    .filter((m): m is ProviderModel => m !== null)
    .slice(0, MAX_MODELS);
  return { ok: true, models };
}

/** 真实拉取模型清单：OpenAI 兼容走 /models，Ollama 先试 /api/tags 再退回 /models */
export async function pullModels(baseUrl: string, kind: ProviderKind, key: string): Promise<PullResult> {
  if (!baseUrl) return { ok: false, message: '还没填接口地址', latencyMs: 0 };
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PULL_TIMEOUT_MS);
  const headers: Record<string, string> = { accept: 'application/json' };
  if (key) headers.authorization = 'Bearer ' + key;
  const candidates = kind === 'ollama' ? [baseUrl + '/api/tags', baseUrl + '/models'] : [baseUrl + '/models'];
  let lastError = '';
  try {
    for (const url of candidates) {
      const result = await attemptPull(url, headers, controller.signal).catch((err: unknown) => ({
        ok: false as const,
        message: (err instanceof Error ? err.message : String(err)) + '（' + url + '）',
        latencyMs: 0,
      }));
      if (result.ok) return result;
      lastError = result.message;
    }
    return { ok: false, message: lastError || '拉取失败：没有可用的模型清单接口', latencyMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

/** 没有模型时的兜底探测：只确认接口可达，并明说没跑推理 */
async function reachabilityStatus(record: ProviderRecord, key: string): Promise<ProviderStatus> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PULL_TIMEOUT_MS);
  const target = requestBase(record.baseUrl) + '/models';
  const blocked = await checkProbeUrl(target, { desktop: process.env.SUPEREDU_DESKTOP === '1' });
  if (blocked) {
    clearTimeout(timer);
    return { state: 'failed', detail: blocked, at: new Date().toISOString() };
  }
  try {
    const res = await fetch(target, {
      headers: key ? { authorization: 'Bearer ' + key } : {},
      redirect: 'manual',
      signal: controller.signal,
    });
    const latencyMs = Date.now() - started;
    if (res.ok) {
      return { state: 'ok', detail: '接口可达（/models 200），但清单为空、还没启用模型，未跑推理探针', latencyMs, at: new Date().toISOString() };
    }
    return { state: 'failed', detail: 'HTTP ' + res.status, latencyMs, at: new Date().toISOString() };
  } catch (err) {
    return { state: 'failed', detail: err instanceof Error ? err.message : String(err), latencyMs: Date.now() - started, at: new Date().toISOString() };
  } finally {
    clearTimeout(timer);
  }
}

/** 连通性探测：有模型就跑 1 token 真推理，没有模型就只测接口可达 */
export async function probeProvider(record: ProviderRecord, key: string): Promise<ProviderStatus> {
  const model = record.models.find((m) => m.enabled) ?? record.models[0];
  if (!model) return reachabilityStatus(record, key);
  const pref: ModelPref = {
    provider: pickProviderOf(record.kind),
    model: model.id,
    baseUrl: record.baseUrl,
    hasKey: Boolean(key),
    kind: record.kind === 'ollama' ? 'local' : 'remote',
  };
  const result = await probeModel(pref, key || (record.kind === 'ollama' ? 'ollama-local' : undefined));
  return {
    state: result.status === 'ok' ? 'ok' : result.status === 'skipped' ? 'skipped' : 'failed',
    detail: result.detail,
    ...(result.latencyMs ? { latencyMs: result.latencyMs } : {}),
    at: new Date().toISOString(),
  };
}