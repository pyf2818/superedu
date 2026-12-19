/**
 * 输入框里「/」和「@」的候选列表：内置指令 + 这个 Agent 的技能库与工作流库 + 两个构建入口。
 * 单独成文件，AgentComposer 只负责渲染和键盘选择。
 */
import { ensureMind, type MindAgentId } from './agent-mind.ts';

export interface QuickInsertItem {
  trigger: string;
  label: string;
  desc: string;
  insert: string;
}

export const SLASH_COMMANDS: QuickInsertItem[] = [
  { trigger: '/boppps', label: 'BOPPPS 教学设计', desc: '导入-目标-前测-参与-后测-总结六段教案', insert: '请按 BOPPPS 六段式教学法设计完整教案：' },
  { trigger: '/3d', label: '生成 3D / 交互演示', desc: '单文件 HTML5/Three.js 可交互动画课件', insert: '请编写单文件可交互可视化动画网页，包含分步控制与随堂自测：' },
  { trigger: '/outline', label: '先出大纲待确认', desc: 'Plan Mode：确认结构后再批量渲染课件', insert: '请先给出详细结构大纲供我确认，再生成后续完整产物：' },
  { trigger: '/verify', label: '交叉核对与校验', desc: '对照目标与数据一致性逐项检查', insert: '请核对当前工作区产物与源数据的一致性并标注问题：' },
];

export const AT_ITEMS: QuickInsertItem[] = [
  { trigger: '@知识库', label: '检索已选知识库', desc: '强制从课程知识库取证并带 [n] 引用', insert: '请优先检索已选知识库并标注 [n] 原文出处，' },
  { trigger: '@工作区', label: '读取工作区文件', desc: '先扫描工作区目录再动手', insert: '请先列出并读取本机工作区里的相关文件，' },
];

/** @ 候选：内置两个 + 这个 Agent 的技能与工作流库（服务端沉淀的也在 loadMind 后进来） */
export function buildAtItems(agentId?: MindAgentId): QuickInsertItem[] {
  const list = [...AT_ITEMS];
  if (!agentId) return list;
  const mind = ensureMind(agentId);
  for (const skill of mind.skills) list.push({ trigger: '@skill:' + skill.name, label: '技能 ' + skill.name, desc: skill.desc || '技能库', insert: skill.prompt });
  for (const wf of mind.workflows) {
    const steps = wf.steps.map((step, i) => (i + 1) + '. ' + step).join('\n');
    list.push({ trigger: '@wf:' + wf.name, label: '工作流 ' + wf.name, desc: wf.goal || '工作流库', insert: '按工作流「' + wf.name + '」一步步来：\n' + steps });
  }
  return list;
}

/** 斜杠全量列表：内置指令 → 技能库 → 工作流库 → 构建入口 */
export function buildSlashItems(agentId?: MindAgentId): QuickInsertItem[] {
  const list: QuickInsertItem[] = [...SLASH_COMMANDS];
  if (agentId) {
    const mind = ensureMind(agentId);
    for (const skill of mind.skills) {
      list.push({ trigger: '/skill:' + skill.name, label: skill.name, desc: skill.desc || '技能库', insert: skill.prompt });
    }
    for (const wf of mind.workflows) {
      const steps = wf.steps.map((step, i) => (i + 1) + '. ' + step).join('\n');
      list.push({ trigger: '/wf:' + wf.name, label: wf.name, desc: wf.goal || '工作流库', insert: '按工作流「' + wf.name + '」一步步来：\n' + steps });
    }
  }
  list.push(
    { trigger: '/skill-create', label: '新建技能', desc: '对话构建一个新技能，保存到技能库', insert: '' },
    { trigger: '/skill-workflow', label: '新建工作流', desc: '对话构建一个工作流，保存到工作流库', insert: '' },
  );
  return list;
}

/** 看当前输入：末尾是「/」或「/片段」就出斜杠列表，末尾是「@」就出上下文列表 */
export function parseQuickDraft(draft: string, agentId?: MindAgentId): { mode: 'slash' | 'at' | null; items: QuickInsertItem[] } {
  if (draft.endsWith('@')) return { mode: 'at', items: buildAtItems(agentId) };
  const m = draft.match(/(?:^|\s)\/(\S*)$/);
  if (!m) return { mode: null, items: [] };
  const list = buildSlashItems(agentId);
  const q = (m[1] ?? '').toLowerCase();
  return { mode: 'slash', items: q ? list.filter((item) => (item.trigger + ' ' + item.label + ' ' + item.desc).toLowerCase().includes(q)) : list };
}