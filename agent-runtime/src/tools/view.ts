/** 工具视图：把 ToolSpec 折成前端可直接渲染的能力项（风险、参数、是否产物），逻辑只写一次 */
import type { ToolSpec } from './types.ts';
import { toCapability } from './catalog.ts';

export interface ToolViewItem {
  name: string;
  description: string;
  risk: string;
  parameters: Record<string, unknown>;
  group: string;
  label: string;
  reason: string;
  needsApproval: boolean;
  producesArtifact: boolean;
}

export function toolViews(specs: ToolSpec[]): ToolViewItem[] {
  return specs.map((t) => {
    const capability = toCapability(t);
    return {
      name: t.name,
      description: t.description,
      risk: capability.risk,
      parameters: capability.parameters,
      group: capability.group,
      label: capability.label,
      reason: capability.reason,
      needsApproval: capability.needsApproval,
      producesArtifact: capability.producesArtifact,
    };
  });
}