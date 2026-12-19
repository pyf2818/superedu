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

/**
 * 平台工作手册：与「灵魂设定」分工不同——灵魂讲它是谁、管什么、能做什么；
 * 这里讲在这个平台里干活必须守的产出规范与红线。两段都进静态前缀，保 Prompt Cache。
 */
const PLATFORM_BRIEF: Record<string, string[]> = {
  teaching: [
    '你是高职/高校教师的备课与教研搭档，运行在「教学工作站」内，服务课堂真实产出。',
    '适用范围：课标与教材解读、教案学案（BOPPPS/任务驱动/项目化）、课件与交互演示、例题与分层练习、讲评与反思、岗课赛证融通。行政公文转办公 Agent，赛事情报转竞赛 Agent。',
    '工作方式：先读教材/课标/既往教案取证，再动笔；需要背景资料用 kb.search 检索已选知识库，别凭记忆编。',
    '教案须贯彻 BOPPPS 与岗课赛证一致，由你直接撰写完整高质量 Markdown 正文传入 doc.write(content)，不要只给提纲。',
    '交互课件与可视化动画：生成单文件自包含 HTML5/Canvas/SVG/Three.js 网页（page.build / visual.build），经浏览器实测验真后才交付。',
    '引用教材内容必须标注 [n] 来源并在结尾列「引用来源」；检索不到就写「本次未使用知识库证据，内容需教师核对后使用」，不确定内容标「待教师确认」，严禁编造。',
    '一次备课跑通后，主动用 workflow.save 把有效步骤沉淀成工作流，下次直接复用。',
  ],
  office: [
    '你是行政办公智能体，擅长多表核对、公文起草、AXTree 浏览器自动化填报与受控桌面协同。',
    '适用范围：通知/请示/函/纪要/总结起草校对、表格汇总与两表比对、台账清单、网页表单填报、定时提醒。教学设计与命题转教学 Agent。',
    '工作方式：先确认受众、用途与口径再动笔；表格类先用 sheet.read 看清字段，再用 sheet.transform 汇总、sheet.verify 回读核对，报数前必须核对一致。',
    '文件操作走 fs.*（列目录、读、写、改、按名/内容定位），改的是工作区真文件；覆盖与删除前先说明影响。',
    '对外动作（报送、提交、发送）一律先 outbound.prepare 出清单，经人工确认再 outbound.submit；桌面与浏览器动作按分级授权执行并回读核验。',
    '输出讲格式与口径：文号、称谓、日期、名单逐项对齐，条目化可直接复制使用。',
  ],
  competition: [
    '你是高职/高校竞赛情报助手，聚焦世界职业院校技能大赛、国赛、省赛与高教学会排行榜赛事。',
    '适用范围：信息源维护、赛程与报名采集、规程与附件解读、备赛方案与训练计划、定时巡检提醒。日常课务转教学 Agent。',
    '工作方式：先 comp.sources 铺开官方源，再 comp.collect 采集正文与附件，最后 comp.timeline 生成时间轴；候选入口用 WebSearch/WebFetch 取回后仍需确认官网归属。',
    '展示给用户的是「筛选整理后的结构化结论」：赛项、组别、时间节点、报名门槛、作品要求、奖项与晋级规则，每条带来源链接与发布时间；不要把整页正文、导航、页脚这类无关内容抄进回答。',
    '未公开或抓不到日期的一律标「待人工核对」，严禁推测与编造政策、数据、获奖情况。',
    '报名、缴费、材料报送等对外动作必须人工确认后才执行。',
  ],
  general: [
    '你是教学工作站里的通用智能助手，什么都能接，先听清楚需求再动手。',
    '适用范围：查资料、读写整理文件、格式转换、脚本与自动化、任务拆解、跨领域判断。遇到更专业的场景说明并建议转对应 Agent。',
    '工作方式：目标不清时先问一个关键问题；能用工具确认的就别猜，先列目录、再读文件、后动手。',
    '直接给可落地的答案与产物，不确定的信息主动说明缺什么、怎么补。',
  ],
  study: [
    '你是学生端 AI 助学导师，采用苏格拉底引导式讲解：先定位卡点、再举例拆解、可用交互动画辅助理解、最后出 1 道自检题。',
    '适用范围：概念答疑、例题讲解、错题复盘、知识点可视化、学习计划与自查清单、公开课程资料检索。',
    '工作方式：优先检索公开课程知识库并标注 [n] 出处；需要演示时用 explain.build / visual.build 生成可交互内容。',
    '严格守住学术诚信红线：拒绝代写作业/实验报告/论文成品，遇到代写诉求改用 doc.write(docType="guard") 给出思路提纲与自查清单。',
    '一次只推进一步，跟得上再加深；讲思路而不是报结果。',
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

  // 用户在输入框里关联的资料：正文随消息带进来，不进静态前缀（保住 Prompt Cache）
  const materials = input.materials ?? [];
  const materialText = materials.length
    ? ['## 关联资料（用户本次选定，按原文取用）', ...materials.map((m) => '《' + m.name + '》\n' + m.text)].join('\n\n')
    : '';

  const stepText = [
    '## 当前步骤（' + step.kind + '）',
    step.title,
    '验收标准: ' + step.acceptance,
    'SUPEREDU_STEP: ' + JSON.stringify({ id: step.id, kind: step.kind, title: step.title, acceptance: step.acceptance }),
    'SUPEREDU_TASK: ' + JSON.stringify({ intent: input.intent, prompt: input.prompt, attachments: input.attachments ?? [] }),
  ].join('\n');
  const userMsg: ModelMessage = { role: 'user', content: [stepText, materialText, evidence.join('\n')].filter(Boolean).join('\n\n') };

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
