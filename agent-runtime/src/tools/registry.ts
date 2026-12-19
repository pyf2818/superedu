/** 工具注册表：主循环只认注册表，不认识具体工具；支持全集目录（catalog）与核心收敛集（coreSpecs） */
import type { ToolContext, ToolResult } from '../core/types.ts';
import type { ToolSpec } from './types.ts';
import { fsTools } from './fs.ts';
import { kbTools } from './kb.ts';
import { docTools } from './doc.ts';
import { pageTools } from './page.ts';
import { sheetTools } from './sheet.ts';
import { webTools } from './web.ts';
import { outboundTools } from './outbound.ts';
import { competitionTools } from './competition/tools.ts';
import { computerTools } from './computer/tools.ts';
import { browserTools } from './browser/tools.ts';
import { officeTools } from './office/tools.ts';
import { memoryTools } from './memory.ts';
import { locateTools } from './locate.ts';
import { visualTools } from './visual.ts';
import { imageTools } from './image.ts';
import { agentKitTools } from './agent-kit.ts';
import { protocolSpecs } from '../protocol/index.ts';
import type { ProtocolDeps } from '../protocol/types.ts';
import { applyProfile, selectCoreTools } from './profiles.ts';

export interface ToolRegistry {
  specs(platform?: string): ToolSpec[];
  /** 核心收敛工具集：供主循环注入模型，支持通过 ToolSearch 动态解锁延迟工具 */
  coreSpecs(platform?: string, unlocked?: Set<string>, extra?: string[]): ToolSpec[];
  get(name: string): ToolSpec | undefined;
  run(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult>;
  promptDescriptor(platform?: string): string;
}

/**
 * ToolSearch 命中后解锁：显式命中的工具名 + 按关键词在名称/描述里匹配到的工具。
 * 单独成函数，是为了让 run() 的嵌套回到 4 层以内（max-depth 红线），行为不变。
 */
function unlockFromSearch(
  all: ToolSpec[],
  byName: Map<string, ToolSpec>,
  args: Record<string, unknown>,
  data: unknown,
  unlocked: Set<string>,
): void {
  const matches = (data as { matches?: unknown[] } | undefined)?.matches;
  const names = Array.isArray(matches) ? matches.filter((m): m is string => typeof m === 'string') : [];
  for (const name of names) {
    if (byName.has(name)) unlocked.add(name);
  }
  const q = typeof args.query === 'string' ? args.query.replace(/^select:/i, '').trim().toLowerCase() : '';
  if (!q) return;
  for (const spec of all) {
    if (spec.name.toLowerCase().includes(q) || spec.description.toLowerCase().includes(q)) unlocked.add(spec.name);
  }
}

export function createToolRegistry(extra: ToolSpec[] = [], protocolDeps?: ProtocolDeps): ToolRegistry {
  const protocol = protocolSpecs(protocolDeps);
  const all = [
    ...fsTools, ...kbTools, ...docTools, ...pageTools, ...sheetTools, ...webTools, ...outboundTools,
    ...competitionTools, ...computerTools, ...browserTools, ...officeTools,
    ...memoryTools, ...locateTools, ...visualTools, ...imageTools,
    ...agentKitTools,
    ...protocol,
    ...extra,
  ];
  const byName = new Map(all.map((t) => [t.name, t]));
  return {
    specs: (platform) => applyProfile(all, platform),
    coreSpecs: (platform, unlocked, extra) => selectCoreTools(all, platform, unlocked, extra),
    get: (name) => byName.get(name),
    async run(name, args, ctx) {
      const tool = byName.get(name);
      if (!tool) return { ok: false, digest: '未知工具：' + name, error: 'unknown_tool' };
      try {
        const res = await tool.handler(args, ctx);
        // 若调用 ToolSearch 成功命中工具，则自动将其加入当前上下文解锁池，下轮即可直接传参调用
        if (name === 'ToolSearch' && res.ok && ctx.unlockedTools) {
          unlockFromSearch(all, byName, args, res.data, ctx.unlockedTools);
        }
        return res;
      } catch (err) {
        return { ok: false, digest: '工具执行失败：' + (err instanceof Error ? err.message : String(err)), error: 'tool_error' };
      }
    },
    promptDescriptor(platform) {
      return selectCoreTools(all, platform).map((t) => {
        const params = Object.entries(t.parameters)
          .map(([k, p]) => k + (p.required ? '' : '?') + ':' + p.type)
          .join(', ');
        return '- ' + t.name + '(' + params + ') — ' + t.description;
      }).join('\n');
    },
  };
}
