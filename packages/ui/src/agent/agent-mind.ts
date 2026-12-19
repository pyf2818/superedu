/**
 * Agent 的「大脑」：灵魂设定、技能库、工作流库、记忆。
 * 灵魂与记忆来自服务端；技能、工作流仍落在浏览器本机，按 agentId 分开存。
 */
import { reactive, ref, watch } from 'vue';
import { agentMinds, defaultAgentSoul, type AgentExperienceView, type MindPlatform } from '@superedu/sdk';

export type MindAgentId = 'teaching' | 'office' | 'competition' | 'general' | 'student';

export interface AgentSkill {
  id: string;
  name: string;
  desc: string;
  /** 调用时插入输入框的完整指令 */
  prompt: string;
  builtin?: boolean;
}

export interface AgentWorkflow {
  id: string;
  name: string;
  goal: string;
  steps: string[];
  builtin?: boolean;
}

export interface AgentMemory {
  id: string;
  at: number;
  title: string;
  summary: string;
}

export interface AgentSoul {
  enabled: boolean;
  role: string;
  scope: string;
  abilities: string;
  style: string;
  boundary: string;
}

export interface AgentMind {
  soul: AgentSoul;
  skills: AgentSkill[];
  workflows: AgentWorkflow[];
  memories: AgentMemory[];
  experiences: AgentExperienceView[];
}

export const mindError = ref('');
export const MIND_AGENT_NAMES: Record<MindAgentId, string> = {
  teaching: '教学 Agent',
  office: '办公 Agent',
  competition: '竞赛 Agent',
  general: '通用 Agent',
  student: '助学 Agent',
};

const KEY = 'superedu:agent-mind:v1';

/** 学生端 agentId 对应服务端的 study 平台，其余同名 */
export function platformOf(agentId: MindAgentId): MindPlatform {
  return (agentId === 'student' ? 'study' : agentId) as MindPlatform;
}

/** 灵魂出厂设定只有服务端那一份（sdk 里），前端不再抄一遍免得两边说法不一 */
const SOULS: Record<MindAgentId, AgentSoul> = {
  teaching: defaultAgentSoul('teaching'),
  office: defaultAgentSoul('office'),
  competition: defaultAgentSoul('competition'),
  general: defaultAgentSoul('general'),
  student: defaultAgentSoul('study'),
};

interface Seed { skills: AgentSkill[]; workflows: AgentWorkflow[] }

const SEEDS: Record<MindAgentId, Seed> = {
  teaching: {
    skills: [
      { id: 'b-teach-1', name: 'BOPPPS 教案', desc: '按导入—目标—前测—参与式学习—后测—总结出教案', prompt: '按 BOPPPS 六个环节为这节课写一份教案，每个环节给出时间与师生活动', builtin: true },
      { id: 'b-teach-2', name: '课堂练习命题', desc: '按知识点出分层练习并附答案', prompt: '围绕本节知识点出 6 道分层练习（基础/提升/拓展），附答案与解析', builtin: true },
    ],
    workflows: [
      { id: 'w-teach-1', name: '一节课全套备课', goal: '从课标到课件一步到位', steps: ['检索知识库找课标与教材依据', '写教案', '生成可运行课件', '配课堂练习', '核对三者一致性'], builtin: true },
    ],
  },
  office: {
    skills: [
      { id: 'b-office-1', name: '会议纪要', desc: '把记录整理成结论、待办、责任人', prompt: '把下面的会议记录整理成纪要：结论、待办事项、责任人、截止时间', builtin: true },
      { id: 'b-office-2', name: '通知起草', desc: '按学校公文口吻出通知草稿', prompt: '按学校公文口吻起草一份通知，包含事由、时间地点、要求与联系方式', builtin: true },
    ],
    workflows: [
      { id: 'w-office-1', name: '通知起草到校对', goal: '一份能直接发出去的通知', steps: ['确认事由与受众', '起草正文', '校对格式与称谓', '列出待确认事项'], builtin: true },
    ],
  },
  competition: {
    skills: [
      { id: 'b-comp-1', name: '赛程采集', desc: '从官方入口抽取带证据的赛程节点', prompt: '从这条赛道的官方入口采集报名与赛程时间节点，每个节点附上来源链接', builtin: true },
      { id: 'b-comp-2', name: '规程要点抽取', desc: '把规程拆成参赛资格、组别、作品要求', prompt: '把这份竞赛规程拆成参赛资格、组别、作品要求、提交方式四个部分并标注出处', builtin: true },
    ],
    workflows: [
      { id: 'w-comp-1', name: '铺源到时间轴', goal: '信息源 → 赛程节点 → 时间轴', steps: ['铺开官方信息源', '采集赛程与报名节点', '核对证据链接', '生成时间轴与规程文件'], builtin: true },
    ],
  },
  general: {
    skills: [
      { id: 'b-gen-1', name: '任务拆解', desc: '把一句话目标拆成可执行步骤', prompt: '把这个目标拆成 3~6 个可执行步骤，标出每步的产出物', builtin: true },
    ],
    workflows: [],
  },
  student: {
    skills: [
      { id: 'b-stu-1', name: '错题复盘', desc: '找出错因并给同类练习', prompt: '帮我复盘这道错题：错在哪一步、为什么、再给 2 道同类练习', builtin: true },
    ],
    workflows: [],
  },
};

function load(): Record<string, AgentMind> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, AgentMind>;
  } catch {
    return {};
  }
}

export const minds = reactive<Record<string, AgentMind>>(load());
/** 当前打开的 Agent 档案（null = 抽屉关着） */
export const mindOpen = ref<MindAgentId | null>(null);

let seq = 0;
function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(minds));
  } catch {
    /* 存不下就算了，不因为 localStorage 满把页面弄崩 */
  }
}

export function ensureMind(agentId: MindAgentId): AgentMind {
  if (!minds[agentId]) {
    const seed = SEEDS[agentId];
    minds[agentId] = {
      soul: { ...SOULS[agentId] },
      skills: seed.skills.map((s) => ({ ...s })),
      workflows: seed.workflows.map((w) => ({ ...w, steps: [...w.steps] })),
      memories: [],
  experiences: [],
    };
    persist();
  }
  return minds[agentId]!;
}

export async function setSoul(agentId: MindAgentId, soul: AgentSoul): Promise<void> {
  const platform = platformOf(agentId);
  try {
    const { mind } = await agentMinds.saveSoul(platform, { ...soul });
    const current = ensureMind(agentId);
    Object.assign(current, { soul: mind.soul, memories: mind.memories, experiences: mind.experiences });
    persist();
    mindError.value = '';
  } catch (err) {
    mindError.value = err instanceof Error ? err.message : String(err);
    throw err;
  }
}

export async function loadMind(agentId: MindAgentId): Promise<void> {
  const current = ensureMind(agentId);
  const platform = platformOf(agentId);
  try {
    const { mind } = await agentMinds.get(platform);
    Object.assign(current, { soul: mind.soul, memories: mind.memories, experiences: mind.experiences });
    // 服务端工作区里 Agent 真实沉淀的技能/工作流：按名字去重并入，本地种子不删
    for (const s of mind.skills) if (!current.skills.some((x) => x.name === s.name)) current.skills.push({ ...s, id: 'server:' + s.id });
    for (const w of mind.workflows) if (!current.workflows.some((x) => x.name === w.name)) current.workflows.push({ ...w, id: 'server:' + w.id });
    persist();
    mindError.value = '';
  } catch (err) { mindError.value = '档案服务不可用：' + (err instanceof Error ? err.message : String(err)); }
}

export async function forgetMemory(agentId: MindAgentId, id: string): Promise<void> {
  await agentMinds.forget(platformOf(agentId), id);
  await loadMind(agentId);
}

export function addSkill(agentId: MindAgentId, input: { name: string; desc: string; prompt: string }): AgentSkill {
  const skill: AgentSkill = { id: 's-' + Date.now() + '-' + ++seq, ...input };
  ensureMind(agentId).skills.push(skill);
  persist();
  return skill;
}

export function removeSkill(agentId: MindAgentId, id: string): void {
  const mind = ensureMind(agentId);
  mind.skills = mind.skills.filter((s) => s.id !== id);
  persist();
}

export function addWorkflow(agentId: MindAgentId, input: { name: string; goal: string; steps: string[] }): AgentWorkflow {
  const wf: AgentWorkflow = { id: 'w-' + Date.now() + '-' + ++seq, ...input };
  ensureMind(agentId).workflows.push(wf);
  persist();
  return wf;
}

export function removeWorkflow(agentId: MindAgentId, id: string): void {
  const mind = ensureMind(agentId);
  mind.workflows = mind.workflows.filter((w) => w.id !== id);
  persist();
}

/** 对话沉淀走服务端；拒绝生成一份不会进入模型上下文的浏览器记忆 */
export async function addMemory(agentId: MindAgentId, input: { title: string; summary: string }): Promise<AgentMemory | null> {
  const title = input.title.trim();
  const summary = input.summary.trim();
  if (!title || !summary) return null;
  const { mind } = await agentMinds.remember(platformOf(agentId), { title, summary });
  const current = ensureMind(agentId);
  Object.assign(current, { memories: mind.memories, experiences: mind.experiences });
  persist();
  return mind.memories[0] ? { ...mind.memories[0] } : null;
}

export function openMind(agentId: MindAgentId): void {
  ensureMind(agentId);
  mindOpen.value = agentId;
  void loadMind(agentId);
}

export function closeMind(): void {
  mindOpen.value = null;
}

/** 对话式构建器（/skill-create、/skill-workflow 打开的那个弹窗） */
export const builder = ref<{ agentId: MindAgentId; mode: 'skill' | 'workflow' } | null>(null);

export function openBuilder(agentId: MindAgentId, mode: 'skill' | 'workflow'): void {
  ensureMind(agentId);
  builder.value = { agentId, mode };
}

export function closeBuilder(): void {
  builder.value = null;
}

watch(minds, persist, { deep: true });
