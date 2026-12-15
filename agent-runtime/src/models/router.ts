/** 能力位路由：同一能力位可挂多个 provider，按顺序取第一个可用者。没有可用者就承认没有，不塞替身。 */
import type { Capability, ModelProvider, ProviderInfo } from './provider.ts';
import { AgentModelError, MODEL_REQUIRED_HINT } from './errors.ts';

/** 模型就绪状态：界面据此决定「能不能下任务」，而不是先接任务再假装跑 */
export interface ModelState {
  ready: boolean;
  label: string;
  hint: string;
  providers: ProviderInfo[];
}

export interface ModelRouter {
  /** 取不到就返回 undefined：调用方必须自己决定「如实失败」的表达方式 */
  pick(capability: Capability): ModelProvider | undefined;
  /** 取不到直接抛 model_required：计划、执行这些必须有模型的位置用它 */
  require(capability: Capability): ModelProvider;
  list(): ProviderInfo[];
  ready(): boolean;
  label(): string;
  state(): ModelState;
}

export function createModelRouter(configured: ModelProvider[] = []): ModelRouter {
  const chain = configured.filter((p) => p.available());
  // 能力位专属模型的 provider 只有一项能力；主模型才是「当前生效模型」的代表，
  // 所以标签优先取多能力的那个，免得界面把某个能力位的模型当成全局默认。
  const primary = chain.find((p) => p.capabilities.length > 1) ?? chain[0];
  const label = (): string => primary?.label ?? '未配置模型';
  const pick = (capability: Capability): ModelProvider | undefined =>
    chain.find((p) => p.capabilities.includes(capability)) ?? chain[0];
  const list = (): ProviderInfo[] =>
    configured.map((p) => ({ id: p.id, label: p.label, kind: p.kind, capabilities: p.capabilities, available: p.available() }));
  return {
    pick,
    require(capability) {
      const found = pick(capability);
      if (!found) throw new AgentModelError('model_required', '未配置可用模型，任务无法执行', MODEL_REQUIRED_HINT);
      return found;
    },
    list,
    ready: () => chain.length > 0,
    label,
    state: () => ({ ready: chain.length > 0, label: label(), hint: chain.length > 0 ? '' : MODEL_REQUIRED_HINT, providers: list() }),
  };
}