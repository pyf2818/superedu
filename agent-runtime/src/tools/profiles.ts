/**
 * Agent 能力配置：
 * - 目录展示与校验层面（specs）：后台能力是必备底座，各 Agent 拥有全套工具（差异在推荐顺序 focus）；
 * - 模型注入层面（selectCoreTools）：按领域精选 10–21 个核心工具 + ToolSearch 延迟按需加载，
 *   避免每轮塞入 75 个无关 schema 撑爆上下文与稀释注意力。
 */
import type { ToolSpec } from './types.ts';

export type AgentPlatform = 'teaching' | 'office' | 'competition' | 'study' | 'general';

export interface AgentProfile {
  key: AgentPlatform;
  label: string;
  task: string;
  focus: string[];
  core: string[];
  note: string;
}

export const AGENT_PLATFORMS: AgentPlatform[] = ['teaching', 'office', 'competition', 'study', 'general'];

export const MANDATORY_NOTE = '后台能力是必备的：读写、检索、脚本、定时、子任务每个 Agent 都有，差别只在默认推荐顺序';

export const AGENT_PROFILES: Record<AgentPlatform, AgentProfile> = {
  teaching: {
    key: 'teaching',
    label: '教学',
    task: '备课、课件、练习与讲评',
    focus: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'Write', 'Edit', 'TodoWrite', 'CronCreate', 'TaskCreate', 'Agent'],
    core: [
      'fs.list', 'fs.read', 'fs.write', 'fs.edit', 'fs.locate',
      'memory.search', 'memory.save', 'memory.forget',
      'skill.list', 'skill.save', 'Skill', 'workflow.list', 'workflow.get', 'workflow.save',
      'kb.search', 'fs.list', 'fs.read', 'fs.write', 'fs.edit', 'fs.locate',
      'doc.write', 'page.build', 'visual.build', 'office.read', 'office.export',
    ],
    note: '教学 Agent：读教材与资料、写教案与交互课件、生成 3D/动画演示；高级工具可通过 ToolSearch 按需加载',
  },
  office: {
    key: 'office',
    label: '办公',
    task: '公文、表格、浏览器自动化与桌面协同',
    focus: ['Read', 'Write', 'Edit', 'Grep', 'Bash', 'Glob', 'TodoWrite', 'CronCreate', 'TaskCreate', 'Agent'],
    core: [
      'fs.list', 'fs.read', 'fs.write', 'fs.edit', 'fs.locate',
      'memory.search', 'memory.save', 'memory.forget',
      'skill.list', 'skill.save', 'Skill', 'workflow.list', 'workflow.get', 'workflow.save',
      'sheet.read', 'sheet.transform', 'sheet.verify', 'doc.write', 'office.read', 'office.export',
      'browser.policy', 'browser.fill', 'browser.submit',
      'computer.whitelist', 'computer.observe', 'computer.plan', 'computer.execute',
      'outbound.prepare', 'outbound.submit', 'ToolSearch',
    ],
    note: '办公 Agent：读改写公文表格、AXTree 浏览器自动化、受控桌面协同；高危外发需人工确认',
  },
  competition: {
    key: 'competition',
    label: '竞赛',
    task: '多源赛程追踪、规程解析与备赛方案',
    focus: ['WebSearch', 'WebFetch', 'Read', 'Grep', 'Bash', 'Write', 'Edit', 'TaskCreate', 'TaskOutput', 'Agent'],
    core: [
      'fs.list', 'fs.read', 'fs.write', 'fs.edit', 'fs.locate',
      'memory.search', 'memory.save', 'memory.forget',
      'skill.list', 'skill.save', 'Skill', 'workflow.list', 'workflow.get', 'workflow.save',
      'comp.sources', 'comp.collect', 'comp.timeline', 'web.fetch', 'kb.search',
      'CronCreate', 'CronList', 'ToolSearch',
    ],
    note: '竞赛 Agent：官方源采集、双维赛程时间线、附件规程解析与定时订阅提醒',
  },
  general: {
    key: 'general',
    label: '通用',
    task: '读文件、改文件、查资料、写说明等通用任务',
    focus: ['Read', 'Write', 'Edit', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'Bash', 'TodoWrite', 'TaskCreate'],
    core: [
      'fs.list', 'fs.read', 'fs.write', 'fs.edit', 'fs.locate',
      'memory.search', 'memory.save', 'memory.forget',
      'skill.list', 'skill.save', 'Skill', 'workflow.list', 'workflow.get', 'workflow.save',
      'kb.search', 'fs.list', 'fs.read', 'fs.write', 'fs.edit', 'fs.locate', 'web.fetch',
      'doc.write', 'office.read', 'memory.search', 'memory.save', 'AskUserQuestion', 'ToolSearch',
    ],
    note: '通用 Agent：不限定领域，按需组合检索、读写与文档工具；复杂任务照样可调高级工具',
  },
  study: {
    key: 'study',
    label: '学习',
    task: '引导式答疑、资料分析与可视化讲解',
    focus: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'Write', 'TodoWrite'],
    core: [
      'fs.list', 'fs.read', 'fs.write', 'fs.edit', 'fs.locate',
      'memory.search', 'memory.save', 'memory.forget',
      'skill.list', 'skill.save', 'Skill', 'workflow.list', 'workflow.get', 'workflow.save',
      'kb.search', 'fs.list', 'fs.read', 'fs.locate',
      'doc.write', 'explain.build', 'visual.build', 'office.read',
    ],
    note: '学习 Agent：仅检索公开课程库与个人上传资料，采用启发式引导与可视化动画讲解',
  },
};

export function isAgentPlatform(value: unknown): value is AgentPlatform {
  return typeof value === 'string' && (AGENT_PLATFORMS as string[]).includes(value);
}

export function profileOf(platform?: string): AgentProfile {
  return isAgentPlatform(platform) ? AGENT_PROFILES[platform] : AGENT_PROFILES.teaching;
}

export function profileNote(platform?: string): string {
  return profileOf(platform).note + '（' + MANDATORY_NOTE + '）';
}

export function applyProfile(specs: ToolSpec[], platform: string | undefined): ToolSpec[] {
  if (!platform) return specs;
  const focus = new Set(profileOf(platform).focus);
  const head: ToolSpec[] = [];
  const rest: ToolSpec[] = [];
  for (const spec of specs) {
    if (focus.has(spec.name)) head.push(spec);
    else rest.push(spec);
  }
  return [...head, ...rest];
}

/** 按领域筛选核心工具 + 已由 ToolSearch 解锁的工具，大幅降低每轮 Schema Token 开销 */
/** extra：本次任务由用户显式打开的能力（如联网搜索），不等 ToolSearch 解锁 */
export function selectCoreTools(specs: ToolSpec[], platform?: string, unlocked?: Set<string>, extra?: string[]): ToolSpec[] {
  const core = new Set([...profileOf(platform).core, ...(extra ?? [])]);
  return specs.filter((spec) => core.has(spec.name) || Boolean(unlocked?.has(spec.name)));
}

export function focusToolsOf(platform?: string): string[] {
  return [...profileOf(platform).focus];
}

export function missingMandatory(specs: ToolSpec[], allNames: string[]): string[] {
  const have = new Set(specs.map((spec) => spec.name));
  return allNames.filter((name) => !have.has(name));
}
