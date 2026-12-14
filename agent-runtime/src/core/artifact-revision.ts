/** 产物自修的版本管理：验真失败后模型重做，应替换同一产物的旧失败版，而不是累加成两份 */
import type { ArtifactRef } from '../../../packages/sdk/src/index.ts';

export interface ProducedItem { artifact: ArtifactRef; path?: string }

/**
 * 归档一个产物到 artifacts / produced（一步到位，调用方不要再 push）。
 * 若清单里已有同 (type, title) 且处于 needs_revision 的旧版，复用它的 id、version+1 并移除旧版；
 * 这样 Stop 门禁只看到最新版本，自修成功后任务不会被旧失败版拖住。
 *
 * 只在旧版 is needs_revision 时替换；已 ready 的同名产物保留为独立版本（用户可能再次生成同名课件）。
 */
export function stageArtifact(
  artifacts: ArtifactRef[],
  produced: ProducedItem[],
  incoming: ArtifactRef,
  path?: string,
): ArtifactRef {
  const supersededIndex = produced.findIndex((item) =>
    item.artifact.type === incoming.type
    && item.artifact.title === incoming.title
    && item.artifact.status === 'needs_revision',
  );
  let staged = incoming;
  if (supersededIndex >= 0) {
    const old = produced[supersededIndex]!.artifact;
    staged = { ...incoming, id: old.id, version: old.version + 1 };
    const oldArtifactIndex = artifacts.findIndex((a) => a.id === old.id);
    if (oldArtifactIndex >= 0) artifacts.splice(oldArtifactIndex, 1);
    produced.splice(supersededIndex, 1);
  }
  artifacts.push(staged);
  produced.push({ artifact: staged, path });
  return staged;
}
