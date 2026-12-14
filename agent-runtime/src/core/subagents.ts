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
}

export const SUBAGENTS: SubagentSpec[] = [
  {
    id: 'researcher',
    name: '检索员',
    role: '只找证据：检索知识库、读表格、采官方页面、看白名单与屏幕，不改稿',
    capability: 'fast.chat',
    tools: ['kb.search', 'sheet.read', 'comp.sources', 'comp.collect', 'web.fetch', 'fs.list', 'office.read', 'computer.whitelist', 'computer.observe'],
    kinds: ['search'],
  },
  {
    id: 'analyst',
    name: '研判员',
    role: '拆目标与风险：只读资料，产出分析与口径',
    capability: 'reasoning.long',
    tools: ['kb.search', 'fs.read', 'fs.list', 'sheet.read', 'comp.timeline'],
    kinds: ['reason'],
  },
  {
    id: 'writer',
    name: '撰写员',
    role: '按大纲成稿或出清单：写教案、公文、说明与操作演示清单',
    capability: 'doc.office',
    tools: ['doc.write', 'sheet.transform', 'comp.timeline', 'outbound.prepare', 'computer.plan', 'kb.search', 'fs.read', 'fs.locate'],
    kinds: ['draft'],
  },
  {
    id: 'maker',
    name: '排版员',
    role: '把稿子变成可交付件：网页、3D/动画演示、导出件、待提交清单',
    capability: 'code.generation',
    tools: ['page.build', 'explain.build', 'visual.build', 'sheet.transform', 'office.export', 'outbound.submit', 'fs.list', 'fs.read', 'fs.write'],
    kinds: ['render'],
  },
  {
    id: 'checker',
    name: '校验员',
    role: '按验收标准验产物：不一致就打回，不替作者改',
    capability: 'fast.chat',
    tools: ['sheet.verify', 'fs.read', 'fs.list', 'office.read'],
    kinds: ['verify'],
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

/** 步骤类型 → 负责人：一步只归一个人，避免「谁都要碰一下」 */
export function agentForKind(kind: StepKind): SubagentSpec {
  return SUBAGENTS.find((agent) => agent.kinds.includes(kind)) ?? SUBAGENTS[0]!;
}

/** 分派：把计划逐步派给成员；成员能用的工具只看职责，不因某一步的特殊需要开口子 */
export function dispatchTeam(steps: RuntimePlanStep[]): TeamAssignment[] {
  return steps.map((step) => {
    const agent = agentForKind(step.kind);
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

/** 是否开团队：用户显式开关优先；没表态时，四步以上的复杂任务自动分派 */
export function teamWanted(explicit: boolean | undefined, stepCount: number): boolean {
  if (explicit === true) return stepCount > 0;
  if (explicit === false) return false;
  return stepCount >= 4;
}