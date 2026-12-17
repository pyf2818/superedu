/** 技能 / 工作流工具：所有 Agent 都能列出、保存、复用做法（skill）与多步流程（workflow） */
import type { ToolContext } from '../core/types.ts';
import type { ToolSpec } from './types.ts';
import { str } from './types.ts';
import { loadSkills, loadWorkflows, saveSkill, saveWorkflow, type WorkflowStep } from './skills-store.ts';

function rootOf(ctx: ToolContext): string {
  return ctx.workspace?.root ?? ctx.workspace?.data ?? '';
}

/** 步骤既接受 JSON 数组字符串，也接受每行一条「标题 | 提示词」的写法 */
function parseSteps(raw: string): WorkflowStep[] {
  const text = raw.trim();
  if (!text) return [];
  try {
    const arr = JSON.parse(text) as unknown;
    if (Array.isArray(arr)) {
      return arr.map((item) => {
        if (typeof item === 'string') return { title: item.slice(0, 80), prompt: item };
        const row = item as { title?: unknown; prompt?: unknown };
        return { title: String(row.title ?? '').slice(0, 80) || '步骤', prompt: String(row.prompt ?? row.title ?? '') };
      }).filter((s) => s.prompt);
    }
  } catch {
    // 不是 JSON，按行解析
  }
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const parts = line.split('|').map((p) => p.trim());
    const title = (parts[0] ?? '').slice(0, 80);
    return { title, prompt: parts[1] || title };
  });
}

export const agentKitTools: ToolSpec[] = [
  {
    name: 'skill.list',
    description: '列出工作区里已装好的技能（SKILL.md），看有哪些现成做法可以调用',
    parameters: {},
    async handler(_args, ctx) {
      const skills = loadSkills(rootOf(ctx));
      return { ok: true, digest: skills.length ? skills.map((s) => s.name + (s.description ? '：' + s.description : '')).join('\n') : '工作区里还没有技能', data: skills.map((s) => ({ name: s.name, description: s.description })) };
    },
  },
  {
    name: 'skill.save',
    description: '把一套做法保存成技能（写入 workspace/skills/<name>/SKILL.md），以后可用 Skill 工具调用',
    parameters: {
      name: { type: 'string', description: '技能名（简短、唯一）', required: true },
      description: { type: 'string', description: '一句话说明这个技能做什么' },
      body: { type: 'string', description: '技能正文：步骤、检查项、注意事项', required: true },
    },
    async handler(args, ctx) {
      const name = str(args, 'name').trim();
      const body = str(args, 'body').trim();
      if (!name || !body) return { ok: false, digest: '技能名与正文不能为空', error: 'bad_args' };
      const file = saveSkill(rootOf(ctx), name, str(args, 'description').trim(), body);
      return { ok: true, digest: '已保存技能：' + name, data: { name, file } };
    },
  },
  {
    name: 'workflow.list',
    description: '列出工作区里保存的工作流（多步可复用的任务流程）',
    parameters: {},
    async handler(_args, ctx) {
      const list = loadWorkflows(rootOf(ctx));
      return { ok: true, digest: list.length ? list.map((w) => w.name + '（' + w.steps.length + ' 步）' + (w.description ? '：' + w.description : '')).join('\n') : '工作区里还没有工作流', data: list };
    },
  },
  {
    name: 'workflow.get',
    description: '读取某个工作流的完整步骤，照着一步步执行',
    parameters: { name: { type: 'string', description: '工作流名称', required: true } },
    async handler(args, ctx) {
      const name = str(args, 'name').trim().toLowerCase();
      const hit = loadWorkflows(rootOf(ctx)).find((w) => w.name.toLowerCase() === name);
      if (!hit) return { ok: false, digest: '没有这个工作流：' + name, error: 'not_found' };
      return { ok: true, digest: hit.steps.map((s, i) => (i + 1) + '. ' + s.title + ' — ' + s.prompt).join('\n'), data: hit };
    },
  },
  {
    name: 'workflow.save',
    description: '把可复用的多步做法保存成工作流（写入 workspace/workflows/<name>.json）',
    parameters: {
      name: { type: 'string', description: '工作流名称', required: true },
      steps: { type: 'string', description: '步骤：JSON 数组或每行「标题 | 提示词」', required: true },
      description: { type: 'string', description: '一句话说明适用场景' },
    },
    async handler(args, ctx) {
      const name = str(args, 'name').trim();
      const steps = parseSteps(str(args, 'steps'));
      if (!name || !steps.length) return { ok: false, digest: '工作流名称与步骤不能为空', error: 'bad_args' };
      const file = saveWorkflow(rootOf(ctx), { name, description: str(args, 'description').trim(), steps });
      return { ok: true, digest: '已保存工作流：' + name + '（' + steps.length + ' 步）', data: { name, file, steps: steps.length } };
    },
  },
];