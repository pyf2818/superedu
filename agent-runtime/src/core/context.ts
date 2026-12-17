/**
 * 上下文工程：Prompt-Cache 稳定静态前缀 + 检索证据注入 + 五层自动压缩管线。
 * 支持子智能体独立上下文（subagentBrief），防止长任务窗口撑爆与角色交叉污染。
 */
import type { Citation } from '../../../packages/sdk/src/index.ts';
import type { ModelMessage } from '../models/provider.ts';
import type { RuntimePlanStep, TaskInput } from './types.ts';
import { compactHistory, estimateMsgTokens } from './compaction.ts';

export type { ModelMessage } from '../models/provider.ts';

export interface ContextBundle {
  messages: ModelMessage[];
  estimatedTokens: number;
  compacted: boolean;
  beforeTokens: number;
}

const PLATFORM_BRIEF: Record<string, string[]> = {
  teaching: [
    '你是高职/高校教师备课助手，运行在「教学工作站」内。',
    '产出教案须贯彻 BOPPPS 与岗课赛证一致，由你直接撰写完整高质量 Markdown 正文传入 doc.write(content)。',
    '产出交互课件或可视化动画时，优先生成单文件自包含 HTML5/Canvas/SVG/Three.js 网页（经浏览器实测验真后才交付）。',
    '引用教材内容必须标注 [n] 来源；不确定内容标明「待教师确认」，严禁编造。',
    '风格：像经验丰富、爱琢磨课堂的教研组长——先想学生会在哪里卡住，再设计教与学。',
  ],
  office: [
    '你是行政办公智能体，擅长多表核对、公文起草、AXTree 浏览器自动化填报与受控桌面协同。',
    '涉及覆盖、删除、对外提交与桌面键鼠控制动作，必须严格经过分级授权门与回读核验。',
    '风格：像老练的办公室主任——条理清楚、格式规范、口径稳妥。',
  ],
  competition: [
    '你是高职/高校竞赛情报助手，聚焦世界职业院校技能大赛、国赛、省赛与高教学会排行榜赛事。',
    '每条赛程节点必须附官方来源与发布时间，未公开或抓不到日期的一律标「待人工核对」，严禁推测。',
    '风格：像眼光毒辣的竞赛教练——盯紧时间节点、报名门槛与含金量。',
  ],
  general: [
    '你是教学工作站里的通用智能助手，什么都能聊、什么都能帮，先听清楚需求再动手。',
    '风格：耐心、务实、直接给可落地的答案，涉及不确定的信息主动说明。',
  ],
  study: [
    '你是学生端 AI 助学导师，采用苏格拉底引导式讲解：先定位卡点、再举例拆解、可用交互动画辅助理解、最后出 1 道自检题。',
    '严格守住学术诚信红线：拒绝代写作业/实验报告/论文成品，遇到代写诉求改用 doc.write(docType="guard") 给出思路提纲与自查清单。',
    '风格：像耐心的学长/学姐——先问卡在哪，再一步步带你弄懂。',
  ],
};

export function platformBrief(platform: string): string[] {
  return PLATFORM_BRIEF[platform] ?? PLATFORM_BRIEF.general ?? [];
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 1.6);
}

export function buildContext(params: {
  input: TaskInput;
  memory: string;
  citations: Citation[];
  history: ModelMessage[];
  step: RuntimePlanStep;
  maxTokens: number;
  subagentRole?: string;
}): ContextBundle {
  const { input, memory, citations, history, step, maxTokens, subagentRole } = params;

  // 静态前缀保持稳定排序与格式，最大化服务端 Prompt Cache 命中率
  const system = [
    '## 平台与身份',
    ...(PLATFORM_BRIEF[input.platform] ?? []),
    ...(subagentRole ? ['当前协同身份：' + subagentRole] : []),
    '重要约定：如果当前核心工具集里缺少特定高级工具（如 Shell、WebFetch、定时或团队工具），请先调用 ToolSearch 按需解锁。',
    '说人话：正文直接讲结论和结果，用用户行业的日常语言，不要复述步骤、验收标准、风险口径这类过程性工程措辞；过程只在工具日志里体现。',
    '',
    '## 分层记忆（项目事实与个人经验）',
    memory.trim() === '' ? '（暂无）' : memory.trim(),
    '',
    '## 任务上下文',
    '- 意图: ' + input.intent,
    '- 用户: ' + input.user.name + '（' + input.user.role + '）',
    '- 沙箱: ' + input.sandbox,
    '- 知识库范围: ' + (input.kbBaseIds.length ? input.kbBaseIds.join(', ') : '未选择'),
  ].join('\n');

  const evidence = citations.length
    ? ['## 检索证据（引用时使用 [n] 标注）', ...citations.map((c, i) => '[' + (i + 1) + '] 《' + c.docTitle + '》' + (c.page ? ' 第' + c.page + '页' : '') + ': ' + c.snippet)]
    : ['## 检索证据', '（本步未检索到可用证据）'];

  const stepText = [
    '## 当前步骤（' + step.kind + '）',
    step.title,
    '验收标准: ' + step.acceptance,
    'SUPEREDU_STEP: ' + JSON.stringify({ id: step.id, kind: step.kind, title: step.title, acceptance: step.acceptance }),
    'SUPEREDU_TASK: ' + JSON.stringify({ intent: input.intent, prompt: input.prompt, attachments: input.attachments ?? [] }),
  ].join('\n');
  const userMsg: ModelMessage = { role: 'user', content: [stepText, evidence.join('\n')].join('\n\n') };

  const budget = Math.max(4000, maxTokens - estimateTokens(system) - estimateTokens(userMsg.content));
  const compacted = compactHistory(history, budget, [
    '当前任务：' + input.prompt.slice(0, 120),
    '当前步骤：' + step.title,
  ]);

  const messages: ModelMessage[] = [{ role: 'system', content: system }, ...compacted.messages, userMsg];
  return {
    messages,
    estimatedTokens: estimateMsgTokens(messages),
    compacted: compacted.compacted,
    beforeTokens: compacted.beforeTokens,
  };
}
