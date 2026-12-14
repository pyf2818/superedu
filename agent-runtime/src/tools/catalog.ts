/**
 * 能力目录：把「工具」升级成「能力」——名字、分组、风险级、是否需要人工确认、能否产出交付物。
 * 目的只有一个：运行时 /tools、前端能力面板、文档里的清单必须是同一份事实，不能再各写一份。
 * 每条能力都必须带中文名与一句话说明：面板上只出现英文名，等于没说。
 */
import type { RiskLevel } from '../../../packages/sdk/src/index.ts';
import { classify, needsHuman } from '../policy/levels.ts';
import type { ToolSpec } from './types.ts';
import { PROTOCOL_GROUPS, protocolMetaOf } from './protocol-meta.ts';

export interface Capability {
  name: string;
  /** 分组键：决定前端面板里的分区 */
  group: string;
  /** 中文名（短）：面板上给人看的是这个，不是英文工具名 */
  label: string;
  /** 一句话说明：做什么、边界在哪 */
  desc: string;
  risk: RiskLevel;
  reason: string;
  needsApproval: boolean;
  producesArtifact: boolean;
  /** 来源：内置业务能力 / 协议层能力（Claude Code 对齐） */
  origin: 'builtin' | 'protocol';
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
  image: '图片生成',
  memory: '记忆',
  visual: '教学可视化',
  ...PROTOCOL_GROUPS,
};

/** 内置业务能力的中文短名：从说明里截出来的半句话读不通，这里给准确的名字 */
const LABEL_OVERRIDE: Record<string, string> = {
  'kb.search': '检索知识库',
  'fs.read': '读工作区文件',
  'fs.write': '写工作区文件',
  'fs.edit': '改工作区文件',
  'fs.list': '列目录',
  'fs.locate': '按名/内容找文件',
  'doc.write': '生成文稿',
  'page.build': '生成 HTML 课件',
  'explain.build': '生成讲解动画',
  'visual.build': '生成 3D 课件',
  'sheet.read': '读表格',
  'sheet.transform': '汇总/比对表格',
  'sheet.verify': '核对表格数值',
  'office.read': '读 Office 文档',
  'office.export': '导出多格式文档',
  'outbound.prepare': '生成待提交清单',
  'outbound.submit': '对外提交（需确认）',
  'comp.sources': '列信息源',
  'comp.collect': '采集赛事信息',
  'comp.timeline': '生成赛程时间轴',
  'computer.whitelist': '查白名单',
  'computer.observe': '观察屏幕',
  'computer.screen': '截屏',
  'computer.plan': '生成操作步骤',
  'computer.steps': '回看操作步骤',
  'computer.execute': '执行桌面动作',
  'browser.policy': '查站点规则',
  'browser.fill': '填表（真实浏览器）',
  'browser.submit': '提交网页表单',
  'web.fetch': '抓取网页正文',
  'memory.save': '记一条长期记忆',
  'memory.search': '检索记忆与经验',
  'memory.forget': '删除一条记忆',
  'image.generate': '生成图片',
};

/** 业务工具的说明就是它自己的 description；取不到时退回分组名，但绝不留空 */
function shortLabel(desc: string, fallback: string): string {
  const head = desc.split(/[：，；。]/)[0]?.trim() ?? '';
  if (head.length >= 2 && head.length <= 14) return head;
  if (head.length > 14) return head.slice(0, 13) + '…';
  return fallback;
}

/** 工具名 → 能力条目；未在分级表登记的动作按 L2 保守处理（宁可多问一次） */
export function toCapability(spec: ToolSpec): Capability {
  const profile = classify(spec.name, {});
  const meta = protocolMetaOf(spec.name);
  const base = {
    name: spec.name,
    risk: profile.level,
    reason: profile.reason,
    needsApproval: needsHuman(profile.level),
    producesArtifact: Boolean(spec.producesArtifact),
    parameters: spec.parameters as unknown as Record<string, unknown>,
  };
  if (meta) {
    return { ...base, group: meta.group, label: meta.label, desc: meta.desc, origin: 'protocol' };
  }
  const group = spec.name.split('.')[0] ?? 'other';
  const fallback = GROUP_LABEL[group] ?? '其他能力';
  const desc = spec.description.trim() || fallback;
  const label = LABEL_OVERRIDE[spec.name] ?? shortLabel(desc, fallback);
  return { ...base, group, label, desc, origin: 'builtin' };
}

export function buildCatalog(specs: ToolSpec[]): Capability[] {
  return specs.map(toCapability).sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
}

/** 按分组聚合，前端面板直接按这个渲染分区；分组顺序与 GROUP_LABEL 声明顺序一致（业务组在前、协议组在后） */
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