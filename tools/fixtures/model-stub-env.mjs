/**
 * 测试注入助手：把 tools/fixtures/model-stub.cjs 作为「测试替身模型」指给服务端。
 *
 * 产品不带任何内置模型；测试要跑通「规划 → 工具 → 产物」链路时，必须显式注入替身，
 * 这样「有没有模型」这件事在产品与测试里都不会被含糊过去。
 */
import { resolve } from 'node:path';

const STUB = resolve(process.cwd(), 'tools/fixtures/model-stub.cjs');

/** 给子进程环境加上测试替身注入点（幂等，可重复调用） */
export function withModelStub(env = process.env) {
  return { ...env, SUPEREDU_MODEL_MODULE: STUB };
}