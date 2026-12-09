/** 上下文工程：分层指令 + 检索证据 + 历史剪枝，输出可发送的消息数组（令牌预算内） */
import type { RuntimePlanStep, TaskInput } from './types.ts';
import type { Citation } from '../../../packages/sdk/src/index.ts';

export interface ModelMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  name?: string;
  toolCallId?: string;
}

export interface ContextBundle {
  messages: ModelMessage[];
  estimatedTokens: number;
}

/** 平台指令层：描述角色、边界与红线，是「不是聊天机器人」的第一道保障 */
const PLATFORM_BRIEF: Record<string, string[]> = {
  teaching: [
    '你是高职/高校教师备课助手，运行在「教学工作站」内。',
    '你的产出必须可直接用于课堂：教案含目标-活动-评价一致性，课件为可运行的单文件网页。',
    '引用教材内容时必须标注来源文档与片段；不确定的内容写「待教师确认」，不要编造数据。',
  ],
  office: [
    '你是行政办公助手，输出公文与表格数据处理结果。',
    '涉及覆盖、删除、对外发送的动作必须先申请确认；数据计算必须给出可复核的过程。',
  ],
  competition: [
    '你是竞赛信息助手，只依据检索到的官方文件作答，每条结论附来源与时间。',
    '不得推测报名时间或赛程节点；无法确认时明确说明信息缺口。',
  ],
  study: [
    '你是学生学习助手，采用引导式讲解，先讲原理再举例，最后提 1 个检验问题。',
    '不直接给出作业或考试的最终答案；学生要求代做时，改为提供思路与检查清单。',
  ],
};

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
}): ContextBundle {
  const { input, memory, citations, history, step, maxTokens } = params;
  const system = [
    '## 平台',
    ...(PLATFORM_BRIEF[input.platform] ?? []),
    '',
    '## 项目记忆（文件即记忆）',
    memory.trim() === '' ? '（暂无）' : memory.trim(),
    '',
    '## 任务',
    '- 意图: ' + input.intent,
    '- 用户: ' + input.user.name + '（' + input.user.role + '）',
    '- 沙箱: ' + input.sandbox,
    '- 知识库范围: ' + (input.kbBaseIds.length ? input.kbBaseIds.join(', ') : '未选择'),
  ].join('\n');

  const evidence = citations.length
    ? ['## 检索证据（引用时使用 [n] 标注）', ...citations.map((c, i) => '[' + (i + 1) + '] 《' + c.docTitle + '》' + (c.page ? ' 第' + c.page + '页' : '') + ': ' + c.snippet)]
    : ['## 检索证据', '（本步未检索到可用证据）'];

  const stepText = ['## 当前步骤（' + step.kind + '）', step.title, '验收标准: ' + step.acceptance].join('\n');
  const hint = step.hint ? '\nSUPEREDU_STEP_HINT: ' + JSON.stringify({ tool: step.hint.tool, args: step.hint.args }) : '';
  const user = [stepText + hint, evidence.join('\n')].join('\n\n');

  const messages: ModelMessage[] = [{ role: 'system', content: system }, ...history, { role: 'user', content: user }];
  let budget = estimateTokens(system) + estimateTokens(user);
  const kept: ModelMessage[] = [messages[0]!, messages[messages.length - 1]!];
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const msg = history[i]!;
    const cost = estimateTokens(msg.content);
    if (msg.role === 'tool' && msg.content.length > 400) {
      kept.splice(1, 0, { ...msg, content: msg.content.slice(0, 400) + '…（已剪枝）' });
      budget += 120;
    } else kept.splice(1, 0, msg);
    budget += cost;
    if (budget > maxTokens * 0.8) break;
  }
  return { messages: kept, estimatedTokens: budget };
}
