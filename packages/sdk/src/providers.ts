/** 模型供应商：一套 baseUrl + 一把密钥 + 拉回来的模型清单；密钥只上行，界面只见掩码 */
import { api } from './api.ts';

export type ProviderKind = 'openai-compat' | 'ollama' | 'custom';

/** 模型能力位：供应商内的模型自己分好用途，不再另开一套生图配置 */
export type ModelCapabilityKind = 'chat' | 'image' | 'embedding';

export const MODEL_CAPABILITIES: ModelCapabilityKind[] = ['chat', 'image', 'embedding'];

export const MODEL_CAPABILITY_LABELS: Record<ModelCapabilityKind, string> = {
  chat: '对话',
  image: '生图',
  embedding: '向量',
};

export interface ProviderModelView {
  id: string;
  label: string;
  /** 服务商返回了上下文长度才带，不给就空着 */
  contextLength?: number;
  enabled: boolean;
  /** 用途分类；老数据缺字段时后端按「对话」补齐 */
  capability: ModelCapabilityKind;
}

export interface ProviderStatusView {
  state: 'ok' | 'failed' | 'skipped';
  detail: string;
  latencyMs?: number;
  at: string;
}

export interface ProviderView {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  enabled: boolean;
  models: ProviderModelView[];
  status?: ProviderStatusView;
  lastPullAt?: string;
  createdAt: string;
  hasKey: boolean;
  keyMasked: string;
}

export function fetchProviders(): Promise<{ items: ProviderView[] }> {
  return api.get('/settings/providers');
}

export interface CreateProviderInput {
  name: string;
  baseUrl: string;
  apiKey?: string;
  kind?: ProviderKind;
}

export function createProvider(input: CreateProviderInput): Promise<{ item: ProviderView; pullError: string | null }> {
  return api.post('/settings/providers', input);
}

export function updateProvider(id: string, patch: { name?: string; enabled?: boolean; baseUrl?: string; apiKey?: string }): Promise<{ item: ProviderView }> {
  return api.patch('/settings/providers/' + encodeURIComponent(id), patch);
}

export function setProviderModelEnabled(id: string, modelId: string, enabled: boolean): Promise<{ item: ProviderView }> {
  return api.patch('/settings/providers/' + encodeURIComponent(id) + '/models', { modelId, enabled });
}

/** 改能力位（对话/生图/向量）：一个下拉、一次 PATCH，启用状态不动 */
export function setProviderModelCapability(
  id: string,
  modelId: string,
  capability: ModelCapabilityKind,
): Promise<{ item: ProviderView }> {
  return api.patch('/settings/providers/' + encodeURIComponent(id) + '/models', { modelId, capability });
}

export function pullProviderModels(id: string): Promise<{ item: ProviderView; pullError: string | null }> {
  return api.post('/settings/providers/' + encodeURIComponent(id) + '/pull');
}

export function testProvider(id: string): Promise<{ item: ProviderView }> {
  return api.post('/settings/providers/' + encodeURIComponent(id) + '/test');
}

/** 一个模型一条结果；并发在后端做，界面拿到就能直接标 ✓/✗ */
export interface ModelProbeResult {
  model: string;
  ok: boolean;
  latencyMs: number;
  message: string;
}

export function testAllProviderModels(id: string): Promise<{
  results: ModelProbeResult[];
  okCount: number;
  total: number;
  item: ProviderView;
}> {
  return api.post('/settings/providers/' + encodeURIComponent(id) + '/test-all');
}

export function activateProviderModel(id: string, modelId?: string): Promise<{ model: unknown; applyHint: string }> {
  return api.post('/settings/providers/' + encodeURIComponent(id) + '/activate', { modelId: modelId ?? '' });
}

export function removeProvider(id: string): Promise<{ ok: boolean }> {
  return api.post('/settings/providers/' + encodeURIComponent(id) + '/remove');
}