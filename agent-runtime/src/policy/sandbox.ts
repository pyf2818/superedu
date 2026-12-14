/** 沙箱：一切文件读写都必须落在工作区内，且按模式限制可写范围 */
import { mkdirSync } from 'node:fs';
import { isAbsolute, join, normalize, relative, resolve } from 'node:path';
import type { SandboxMode } from '../../../packages/sdk/src/index.ts';
import type { WorkspacePaths } from '../core/types.ts';

export interface Sandbox {
  paths: WorkspacePaths;
  mode: SandboxMode;
  resolveWrite(rel: string): string;
  resolveRead(rel: string): string;
  assertInside(abs: string): void;
}

export function createSandbox(root: string, mode: SandboxMode, stateRoot?: string): Sandbox {
  const abs = resolve(root);
  // 状态目录（.tasks/.data）默认落在工作区里；用户把工作区指到自己的文件夹时，状态另存，别往人家目录里塞隐藏文件
  const stateAbs = resolve(stateRoot ?? root);
  const paths: WorkspacePaths = {
    root: abs,
    artifacts: join(abs, 'artifacts'),
    uploads: join(abs, 'uploads'),
    tasks: join(stateAbs, '.tasks'),
    data: join(stateAbs, '.data'),
  };
  for (const dir of new Set([paths.root, paths.artifacts, paths.uploads, paths.tasks, paths.data])) mkdirSync(dir, { recursive: true });

  function assertInside(target: string): void {
    const rel = relative(abs, target);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('沙箱拒绝：路径越出工作区 ' + target);
  }
  function toAbs(rel: string): string {
    const cleaned = normalize(rel).replace(/^[/\\]+/, '');
    const target = resolve(join(abs, cleaned));
    assertInside(target);
    return target;
  }

  return {
    paths,
    mode,
    resolveWrite(rel) {
      if (mode === 'read-only') throw new Error('当前为只读模式，已拒绝写入：' + rel);
      return toAbs(rel);
    },
    resolveRead: toAbs,
    assertInside,
  };
}
