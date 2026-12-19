/**
 * 对话模型探针：只验证「能不能连上」，不产生业务内容。
 * 单独成文件的原因：主模型探针与能力位路由探针都要用它，两个模块共用一份实现。
 */
import type { ModelPref, ModelTestResult } from '../../../../packages/sdk/src/index.ts';
import { checkProbeUrl } from './settings-url-guard.ts';
import { requestBase } from './settings-providers-store.ts';

/** 真测：配置不齐就明确 skipped，绝不假装连通；失败把原因原样带回 */
export async function probeModel(model: ModelPref, key?: string): Promise<ModelTestResult> {
  if (!model.baseUrl) return { status: 'skipped', detail: '未填写接口地址（baseUrl），无法测试连通性。' };
  if (!key) return { status: 'skipped', detail: '未保存密钥：本机自建模型（如 Ollama）可留空；云服务需先保存密钥再测试。' };

  const endpoint = model.baseUrl.replace(/\/+$/, '') + '/chat/completions';
  const desktop = process.env.SUPEREDU_DESKTOP === '1';
  const blocked = await checkProbeUrl(endpoint, { desktop });
  if (blocked) return { status: 'failed', detail: blocked };
  const target = requestBase(endpoint);
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(target, {
      method: 'POST',
      redirect: 'manual',
      signal: controller.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ model: model.model || 'default', messages: [{ role: 'user', content: 'ping' }], max_tokens: 1, stream: false }),
    });
    const latencyMs = Date.now() - started;
    if (res.status >= 300 && res.status < 400) return { status: 'failed', detail: '探针不允许重定向（HTTP ' + res.status + '）', latencyMs };
    if (!res.ok) return { status: 'failed', detail: 'HTTP ' + res.status, latencyMs };
    await res.text();
    return { status: 'ok', detail: '连通性正常：模型返回了 1 token 探针结果。', latencyMs };
  } catch (err) {
    return { status: 'failed', detail: err instanceof Error ? err.message : String(err), latencyMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}
