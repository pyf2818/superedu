/**
 * 模型装配：环境变量 + 能力位路由 → 可用 provider 列表。产品默认什么都不装，没配模型就是没配模型。
 *
 * SUPEREDU_MODEL_MODULE 是**依赖注入**点，不是内置模型：只有测试脚手架会指向
 * tools/fixtures/model-stub.cjs（确定性测试替身），产品代码里不存在任何脚本模型实现。
 *
 * 能力位路由：设置里单独配了模型的能力位，会被装配成专属 provider 并排在主模型前面，
 * 这样「教案走 A、答疑走 B」在运行时真的成立，而不是只停留在设置页上。
 */
import { createRequire } from 'node:module';
import { createOpenAiCompatProvider, providerFromEnv } from '../../../agent-runtime/src/models/openai-compat.ts';
import type { ModelProvider } from '../../../agent-runtime/src/models/provider.ts';
import type { ProviderProfile } from './routes/settings-routing.ts';

interface StubModule { createProviders?: (env: Record<string, string | undefined>) => ModelProvider[] }

export function providersFromEnv(
  env: Record<string, string | undefined>,
  routes: ProviderProfile[] = [],
): ModelProvider[] {
  const list: ModelProvider[] = [];
  // 专属路由优先：路由器按「第一个声明了该能力位的 provider」挑选
  for (const route of routes) {
    if (!route.baseUrl || !route.model) continue;
    list.push(createOpenAiCompatProvider({
      id: 'route-' + route.capability,
      label: '能力位模型（' + route.capability + ' · ' + route.model + '）',
      baseUrl: route.baseUrl,
      apiKey: route.apiKey ?? env.SUPEREDU_MODEL_API_KEY,
      model: route.model,
      capabilities: [route.capability as never],
      kind: route.kind,
    }));
  }
  const real = providerFromEnv(env);
  if (real) list.push(real);
  const modulePath = env.SUPEREDU_MODEL_MODULE;
  if (!modulePath) return list;
  try {
    const mod = createRequire(import.meta.url)(modulePath) as StubModule;
    const injected = mod.createProviders?.(env) ?? [];
    list.push(...injected);
  } catch (err) {
    console.error('[model] 注入的模型模块加载失败：' + (err instanceof Error ? err.message : String(err)));
  }
  return list;
}
