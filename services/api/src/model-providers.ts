/**
 * 模型装配：环境变量 → 可用 provider 列表。产品默认什么都不装，没配模型就是没配模型。
 *
 * SUPEREDU_MODEL_MODULE 是**依赖注入**点，不是内置模型：只有测试脚手架会指向
 * tools/fixtures/model-stub.cjs（确定性测试替身），产品代码里不存在任何脚本模型实现。
 */
import { createRequire } from 'node:module';
import { providerFromEnv } from '../../../agent-runtime/src/models/openai-compat.ts';
import type { ModelProvider } from '../../../agent-runtime/src/models/provider.ts';

interface StubModule { createProviders?: (env: Record<string, string | undefined>) => ModelProvider[] }

export function providersFromEnv(env: Record<string, string | undefined>): ModelProvider[] {
  const list: ModelProvider[] = [];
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