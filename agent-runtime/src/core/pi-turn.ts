/**
 * 轮间准备（从 pi-loop 拆出，只为守住单文件体积门禁，语义未变）。
 * 对应上游 `prepareNextTurn`：压缩后换上下文或切模型；准备期间可能又来了插话，
 * 只有此前没取到插话时才再取一次，避免一次吞掉两条（上游同样只 poll 一次）。
 */
import type { PiContext, PiLoopConfig, PiMessage, PiNextTurnSnapshot } from './pi-types.ts';

export interface TurnPrep {
  context: PiContext;
  prepared: PiMessage[];
  pending: PiMessage[];
  started: boolean;
}

export async function collect(source?: () => Promise<PiMessage[]> | PiMessage[]): Promise<PiMessage[]> {
  if (!source) return [];
  return (await source()) ?? [];
}

export async function prepareTurn(
  lastTurn: PiNextTurnSnapshot | undefined,
  config: PiLoopConfig,
  context: PiContext,
  pending: PiMessage[],
): Promise<TurnPrep> {
  if (!lastTurn) return { context, prepared: [], pending, started: false };
  const snapshot = await config.prepareNextTurn?.(lastTurn);
  const nextPending = pending.length === 0 ? await collect(config.getSteeringMessages) : pending;
  return { context: snapshot?.context ?? context, prepared: snapshot?.messages ?? [], pending: nextPending, started: true };
}