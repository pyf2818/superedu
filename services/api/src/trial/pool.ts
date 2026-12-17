/**
 * 早期游客试用沙箱池（已停用）：过去每个游客会话一个独立目录 + 独立 Runtime，登出即删。
 * 现在游客数据落正式工作区（users/<id>），这里只保留 sweep 用于清理历史 .trial 残留。
 */
/**
 * 游客试用沙箱池：每个游客会话一个独立工作区 + 一个独立 Runtime。
 * 为什么不是一个共享目录：两个人在同一场演示里同时点开课件，产物文件名会互相覆盖。
 * 为什么不做持久化：游客数据「不入库」是产品口径，所以目录建在工作区的 .trial 下，
 * 登出即删、启动时整目录清空——服务重启后不存在「上一场游客留下的东西」。
 */
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { createRuntime, type Runtime } from '../../../../agent-runtime/src/index.ts';
import type { ModelProvider } from '../../../../agent-runtime/src/models/provider.ts';

export interface TrialPool {
  /** 试用沙箱根目录（产物、上传、任务日志都落在这里） */
  rootFor(trialId: string): string;
  runtimeFor(trialId: string): Runtime;
  dispose(trialId: string): void;
  /** 启动时清空整池：上一进程的游客数据本来就没入库，留着只会让「产物中心」看起来像正式数据 */
  sweep(): void;
  size(): number;
}

const SAFE_ID = /^[a-zA-Z0-9._-]{1,40}$/;

export function createTrialPool(opts: {
  root: string;
  env: Record<string, string | undefined>;
  /** 模型 provider 由装配层注入：池子不认识模型来源，也不自带任何替身 */
  providers?: ModelProvider[];
  limit?: number;
  /** 新沙箱初始化钩子：由装配层注入（例如铺一份示例源表），池子本身不认识业务 */
  onInit?: (root: string) => void;
}): TrialPool {
  const limit = opts.limit ?? 6;
  const entries = new Map<string, { runtime: Runtime; root: string }>();

  function dirOf(trialId: string): string {
    // 目录名来自票据派生 ID，仍然过一遍白名单：拼路径的地方不做「信任上游」这种假设
    if (!SAFE_ID.test(trialId)) throw new Error('非法的试用沙箱标识：' + trialId);
    const dir = join(opts.root, trialId);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  function evictOldest(): void {
    const first = entries.keys().next();
    if (first.done) return;
    dispose(first.value);
  }

  function dispose(trialId: string): void {
    const entry = entries.get(trialId);
    entries.delete(trialId);
    if (!entry) return;
    rmSync(entry.root, { recursive: true, force: true });
    // 登出时任务可能还在收尾写日志：几秒后再扫一次，避免「退出后目录又被重建」的残留
    const timer = setTimeout(() => rmSync(entry.root, { recursive: true, force: true }), 4000);
    timer.unref?.();
  }

  return {
    rootFor: dirOf,
    runtimeFor(trialId) {
      const found = entries.get(trialId);
      if (found) return found.runtime;
      while (entries.size >= limit) evictOldest();
      const root = dirOf(trialId);
      opts.onInit?.(root);
      const runtime = createRuntime({ workspaceRoot: root, env: opts.env, providers: opts.providers });
      entries.set(trialId, { runtime, root });
      return runtime;
    },
    dispose,
    sweep() {
      rmSync(opts.root, { recursive: true, force: true });
      mkdirSync(opts.root, { recursive: true });
      entries.clear();
    },
    size: () => entries.size,
  };
}

/** 供诊断用：列出磁盘上残留的试用目录（正常应为空） */
export function listTrialDirs(root: string): string[] {
  if (!existsSync(root)) return [];
  try {
    return readdirSync(root).filter((name) => statSync(join(root, name)).isDirectory());
  } catch {
    return [];
  }
}