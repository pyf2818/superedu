/** 能力位路由：同一能力位可挂多个 provider，按顺序取第一个可用者，脚本模型永远兜底 */
import type { Capability, ModelProvider, ProviderInfo } from './provider.ts';
import { createScriptedProvider } from './scripted.ts';

export interface ModelRouter {
  pick(capability: Capability): ModelProvider;
  list(): ProviderInfo[];
}

export function createModelRouter(configured: ModelProvider[] = []): ModelRouter {
  const scripted = createScriptedProvider();
  const chain = [...configured, scripted];
  return {
    pick(capability) {
      const found = chain.find((p) => p.available() && p.capabilities.includes(capability));
      return found ?? scripted;
    },
    list() {
      return chain.map((p) => ({ id: p.id, label: p.label, kind: p.kind, capabilities: p.capabilities, available: p.available() }));
    },
  };
}
