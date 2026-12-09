/** 意图路由：唯一真源在运行时 planner 的 INTENT_RULES，这里只做转发，避免「两套规则表」漂移 */
import type { Platform } from '../../../packages/sdk/src/index.ts';
import { detectIntent as detectInRuntime, knownIntents as listRuntimeIntents } from '../../../agent-runtime/src/core/planner.ts';

export function detectIntent(platform: Platform, prompt: string): string {
  return detectInRuntime(platform, prompt);
}

export function knownIntents(platform: Platform): string[] {
  return listRuntimeIntents(platform);
}
