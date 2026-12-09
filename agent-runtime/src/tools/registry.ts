/** 工具注册表：主循环只认注册表，不认具体工具，因此新增能力零改动内核 */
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

export interface ToolRegistry {
  specs(): ToolSpec[];
  get(name: string): ToolSpec | undefined;
  run(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult>;
  promptDescriptor(): string;
}

export function createToolRegistry(extra: ToolSpec[] = []): ToolRegistry {
  const all = [...fsTools, ...kbTools, ...docTools, ...pageTools, ...sheetTools, ...webTools, ...outboundTools, ...competitionTools, ...computerTools, ...browserTools, ...officeTools, ...extra];
  const byName = new Map(all.map((t) => [t.name, t]));
  return {
    specs: () => all,
    get: (name) => byName.get(name),
    async run(name, args, ctx) {
      const tool = byName.get(name);
      if (!tool) return { ok: false, digest: '未知工具：' + name, error: 'unknown_tool' };
      try {
        return await tool.handler(args, ctx);
      } catch (err) {
        return { ok: false, digest: '工具执行失败：' + (err instanceof Error ? err.message : String(err)), error: 'tool_error' };
      }
    },
    promptDescriptor() {
      return all.map((t) => {
        const params = Object.entries(t.parameters)
          .map(([k, p]) => k + (p.required ? '' : '?') + ':' + p.type)
          .join(', ');
        return '- ' + t.name + '(' + params + ') — ' + t.description;
      }).join('\n');
    },
  };
}
