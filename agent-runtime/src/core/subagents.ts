/**
 * 子智能体：把「一个大任务」拆成职责清楚、工具边界清楚的成员，主循环只做分派与汇总。
 * 两条硬约束在这里落地，而不是写在提示词里：
 *   1) 每个成员只能调用 tools 白名单里的工具，名单外的调用由内核直接拒；
 *   2) 白名单按职责给足（检索员拿不到成文工具，撰稿员拿不到采集工具），不做「按计划点名放行」的特例。
 */
import type { StepKind, RuntimePlanStep } from './types.ts';
import type { Capability as ModelCapability } from '../models/provider.ts';

export interface SubagentSpec {
  id: string;
  name: string;
  /** 一句话职责：界面上给用户看，也用来约束提示词 */
  role: string;
  /** 该成员默认的模型能力位：检索要快、研判要长上下文、排版要代码能力 */
  capability: ModelCapability;
  tools: string[];
  kinds: StepKind[];
  /** 适用平台：缺省通用；界面按平台分组展示，分派不按平台过滤 */
  platform?: string;
  builtin?: boolean;
}

export const SUBAGENTS: SubagentSpec[] = [
  {
    id: 'researcher',
    name: '检索员',
    role: '只找证据：检索知识库、读表格、采官方页面、看白名单与屏幕，不改稿',
    capability: 'fast.chat',
    tools: ['kb.search', 'sheet.read', 'comp.sources', 'comp.collect', 'web.fetch', 'fs.list', 'office.read', 'computer.whitelist', 'computer.observe'],
    kinds: ['search'],
    builtin: true,
  },
  {
    id: 'analyst',
    name: '研判员',
    role: '拆目标与风险：只读资料，产出分析与口径',
    capability: 'reasoning.long',
    tools: ['kb.search', 'fs.read', 'fs.list', 'sheet.read', 'comp.timeline'],
    kinds: ['reason'],
    builtin: true,
  },
  {
    id: 'writer',
    name: '撰写员',
    role: '按大纲成稿或出清单：写教案、公文、说明与操作演示清单',
    capability: 'doc.office',
    tools: ['doc.write', 'sheet.transform', 'comp.timeline', 'outbound.prepare', 'computer.plan', 'kb.search', 'fs.read', 'fs.locate'],
    kinds: ['draft'],
    builtin: true,
  },
  {
    id: 'maker',
    name: '排版员',
    role: '把稿子变成可交付件：网页、3D/动画演示、导出件、待提交清单',
    capability: 'code.generation',
    tools: ['page.build', 'explain.build', 'visual.build', 'sheet.transform', 'office.export', 'outbound.submit', 'fs.list', 'fs.read', 'fs.write'],
    kinds: ['render'],
    builtin: true,
  },
  {
    id: 'checker',
    name: '校验员',
    role: '按验收标准验产物：不一致就打回，不替作者改',
    capability: 'fast.chat',
    tools: ['sheet.verify', 'fs.read', 'fs.list', 'office.read'],
    kinds: ['verify'],
    builtin: true,
  },
  {
    id: 'courseware',
    name: '课件师',
    role: '教学场景专属：把讲稿变成 BOPPPS 分页课件与随堂互动，只管 render 步骤',
    capability: 'code.generation',
    tools: ['page.build', 'explain.build', 'visual.build', 'fs.read', 'kb.search'],
    kinds: ['render'],
    platform: 'teaching',
    builtin: true,
  },
  {
    id: 'curriculum',
    name: '教研员',
    role: '教学场景专属：对照课标与学情拆教学目标、定重难点，只产出分析',
    capability: 'reasoning.long',
    tools: ['kb.search', 'fs.read', 'fs.list', 'sheet.read'],
    kinds: ['reason'],
    platform: 'teaching',
    builtin: true,
  },
  {
    id: 'secretary',
    name: '文秘员',
    role: '办公场景专属：纪要、通知、函件成稿与格式校对，只管成文',
    capability: 'doc.office',
    tools: ['doc.write', 'office.export', 'fs.read', 'fs.locate'],
    kinds: ['draft'],
    platform: 'office',
    builtin: true,
  },
  {
    id: 'tabulator',
    name: '制表员',
    role: '办公场景专属：把杂乱数据清洗成表格、做核对与汇总',
    capability: 'doc.office',
    tools: ['sheet.read', 'sheet.transform', 'sheet.verify', 'fs.read', 'fs.list'],
    kinds: ['draft', 'verify'],
    platform: 'office',
    builtin: true,
  },
  {
    id: 'scout',
    name: '情报员',
    role: '竞赛场景专属：采官方渠道、抽报名与赛程节点，每条带来源',
    capability: 'fast.chat',
    tools: ['comp.sources', 'comp.collect', 'web.fetch', 'kb.search', 'fs.read'],
    kinds: ['search'],
    platform: 'competition',
    builtin: true,
  },
  {
    id: 'coach',
    name: '备赛教练',
    role: '竞赛场景专属：按规程拆参赛策略与分工，产出推进时间轴',
    capability: 'reasoning.long',
    tools: ['kb.search', 'comp.timeline', 'fs.read', 'sheet.read'],
    kinds: ['reason'],
    platform: 'competition',
    builtin: true,
  },
  {
    id: 'tutor',
    name: '伴学导师',
    role: '助学场景专属：把概念拆成可视化讲解与分步演示，语气随学生',
    capability: 'reasoning.long',
    tools: ['kb.search', 'explain.build', 'page.build', 'fs.read'],
    kinds: ['reason', 'render'],
    platform: 'study',
    builtin: true,
  },
];

export interface TeamAssignment {
  stepId: string;
  stepTitle: string;
  agentId: string;
  agentName: string;
  role: string;
  capability: ModelCapability;
  tools: string[];
}

/** 分派入参：自定义专家只有平台归属没有步骤类型——同平台的步骤都可派它 */
export interface ExpertInput {
  id: string;
  name: string;
  role: string;
  capability: 'fast.chat' | 'reasoning.long' | 'doc.office' | 'code.generation';
  tools: string[];
  platform: string;
}

/** 步骤类型 → 负责人：优先派平台专属成员（自定义优先于内置），再退通用成员；一步只归一个人，避免「谁都要碰一下」 */
export function agentForKind(kind: StepKind, platform?: string, extra?: ExpertInput[]): SubagentSpec {
  const all: SubagentSpec[] = extra?.length
    ? [...extra.map((e) => ({ ...e, kinds: [kind] as StepKind[] })), ...SUBAGENTS]
    : SUBAGENTS;
  if (platform) {
    const hit = all.find((agent) => agent.platform === platform);
    if (hit) return hit;
  }
  return all.find((agent) => !agent.platform && agent.kinds.includes(kind)) ?? SUBAGENTS[0]!;
}

/** 分派：把计划逐步派给成员；成员能用的工具只看职责，不因某一步的特殊需要开口子 */
export function dispatchTeam(steps: RuntimePlanStep[], platform?: string, extra?: ExpertInput[]): TeamAssignment[] {
  return steps.map((step) => {
    const agent = agentForKind(step.kind, platform, extra);
    const tools = [...agent.tools];
    return {
      stepId: step.id,
      stepTitle: step.title,
      agentId: agent.id,
      agentName: agent.name,
      role: agent.role,
      capability: agent.capability,
      tools,
    };
  });
}

export function assignmentOf(team: TeamAssignment[], stepId: string): TeamAssignment | undefined {
  return team.find((item) => item.stepId === stepId);
}

/** 团队视图：界面与事件共用，按成员聚合各自接手的步骤 */
export function teamView(team: TeamAssignment[]): Array<{ agentId: string; agentName: string; role: string; steps: string[] }> {
  const out: Array<{ agentId: string; agentName: string; role: string; steps: string[] }> = [];
  for (const item of team) {
    const hit = out.find((member) => member.agentId === item.agentId);
    if (hit) hit.steps.push(item.stepTitle);
    else out.push({ agentId: item.agentId, agentName: item.agentName, role: item.role, steps: [item.stepTitle] });
  }
  return out;
}

/** 是否开团队：只有用户显式打开协作才派；没表态一律不派（对标 claude/codex：子智能体不自动上岗） */
export function teamWanted(explicit: boolean | undefined, stepCount: number): boolean {
  // 开关表示「允许协作」，且任务确实值得拆：单步任务仍交给主循环自己跑
  return explicit === true && stepCount >= 2;
}