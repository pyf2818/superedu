/**
 * 能力目录：把「工具」升级成「能力」——名字、分组、风险级、是否需要人工确认、能否产出交付物。
 * 目的只有一个：运行时 /tools、前端能力面板、文档里的清单必须是同一份事实，不能再各写一份。
 */
import type { RiskLevel } from '../../../packages/sdk/src/index.ts';
import { classify, needsHuman } from '../policy/levels.ts';
import type { ToolSpec } from './types.ts';

export interface Capability {
  name: string;
  /** 分组键：工具名前缀，决定前端面板里的分区 */
  group: string;
  label: string;
  risk: RiskLevel;
  reason: string;
  needsApproval: boolean;
  producesArtifact: boolean;
  parameters: Record<string, unknown>;
}

const GROUP_LABEL: Record<string, string> = {
  kb: '知识库检索',
  fs: '工作区文件',
  doc: '文稿产物',
  page: '网页产物',
  explain: '讲解答疑',
  sheet: '表格处理',
  office: '格式转换',
  outbound: '对外提交',
  comp: '竞赛信息',
  computer: '电脑操控',
  browser: '真实浏览器',
  web: '外部页面',
  net: '网络请求',
  shell: '本机命令',
};

/** 工具名 → 能力条目；未在分级表登记的动作按 L2 保守处理（宁可多问一次） */
export function toCapability(spec: ToolSpec): Capability {
  const profile = classify(spec.name, {});
  const group = spec.name.split('.')[0] ?? 'other';
  return {
    name: spec.name,
    group,
    label: GROUP_LABEL[group] ?? '其他能力',
    risk: profile.level,
    reason: profile.reason,
    needsApproval: needsHuman(profile.level),
    producesArtifact: Boolean(spec.producesArtifact),
    parameters: spec.parameters as unknown as Record<string, unknown>,
  };
}

export function buildCatalog(specs: ToolSpec[]): Capability[] {
  return specs.map(toCapability).sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
}

/** 按分组聚合，前端面板直接按这个渲染分区；分组顺序与 GROUP_LABEL 声明顺序一致 */
export function groupCatalog(catalog: Capability[]): Array<{ group: string; label: string; items: Capability[] }> {
  const order = Object.keys(GROUP_LABEL);
  const map = new Map<string, Capability[]>();
  for (const item of catalog) {
    const bucket = map.get(item.group) ?? [];
    bucket.push(item);
    map.set(item.group, bucket);
  }
  return [...map.entries()]
    .map(([group, items]) => ({ group, label: GROUP_LABEL[group] ?? '其他能力', items }))
    .sort((a, b) => {
      const ia = order.indexOf(a.group);
      const ib = order.indexOf(b.group);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
}