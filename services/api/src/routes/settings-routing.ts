/**
 * 能力位路由：把「哪一类任务走哪个模型」显式配置出来。
 *
 * 口径：
 *  - source=default 表示跟随主模型（绝大多数场景用这个）；
 *  - source=custom 时 baseUrl 与 model 必须同时有值，否则回落成 default——
 *    半成品路由会让那个能力位直接失联，比不配更糟。
 */
import { CAPABILITIES, type CapabilityRoute, type CapabilityRouting } from '../../../../packages/sdk/src/index.ts';

export interface ProviderProfile {
  capability: string;
  baseUrl: string;
  model: string;
  kind: 'remote' | 'local';
  /** 路由专属密钥：没有就用主模型密钥 */
  apiKey?: string;
}

export function defaultRouting(): CapabilityRouting {
  const out = {} as CapabilityRouting;
  for (const capability of CAPABILITIES) {
    out[capability] = { source: 'default', baseUrl: '', model: '', kind: 'remote' };
  }
  return out;
}

/** 单条路由是否配置完整：地址与模型名缺一不可 */
export function routeReady(route: CapabilityRoute | undefined): boolean {
  return Boolean(route && route.source === 'custom' && route.baseUrl.trim() && route.model.trim());
}

/** 合并路由 patch：只认四个能力位，不认识的键直接忽略 */
export function mergeRouting(current: CapabilityRouting, patch: unknown): CapabilityRouting {
  const next: CapabilityRouting = { ...current };
  const source = patch && typeof patch === 'object' ? (patch as Record<string, unknown>) : {};
  for (const capability of CAPABILITIES) {
    const incoming = source[capability];
    if (!incoming || typeof incoming !== 'object') continue;
    const raw = incoming as Record<string, unknown>;
    const current2 = current[capability];
    const source2 = raw.source === 'custom' ? 'custom' : raw.source === 'default' ? 'default' : current2.source;
    const baseUrl = raw.baseUrl === undefined ? current2.baseUrl : String(raw.baseUrl).trim().slice(0, 300);
    const model = raw.model === undefined ? current2.model : String(raw.model).trim().slice(0, 120);
    const kind = raw.kind === 'local' ? 'local' : raw.kind === 'remote' ? 'remote' : current2.kind;
    // 配置不全的 custom 路由回落成 default：不把这个能力位打成空的；
    // 只切 source 的 patch（未显式带 baseUrl/model）沿用当前配置，便于界面先切后填。
    const explicit = raw.baseUrl !== undefined || raw.model !== undefined;
    const effective = source2 === 'custom' && explicit && !(baseUrl && model) ? 'default' : source2;
    next[capability] = { source: effective, baseUrl, model, kind };
  }
  return next;
}

/** 抽出真正生效的专属路由：只有配置完整的能力位才会被单独装配成 provider */
export function routingProfiles(routing: CapabilityRouting): ProviderProfile[] {
  const out: ProviderProfile[] = [];
  for (const capability of CAPABILITIES) {
    const route = routing[capability];
    if (!routeReady(route)) continue;
    out.push({
      capability,
      baseUrl: route.baseUrl.trim(),
      model: route.model.trim(),
      kind: route.kind,
    });
  }
  return out;
}

/** 路由是否覆盖了某个能力位：用于让主模型不再抢这个能力位的活 */
export function coveredCapabilities(routing: CapabilityRouting): string[] {
  return routingProfiles(routing).map((p) => p.capability);
}
