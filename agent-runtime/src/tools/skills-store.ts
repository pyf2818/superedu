/** 技能与工作流存储：workspace/skills/<name>/SKILL.md 与 workspace/workflows/<name>.json */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface SkillDoc { name: string; description: string; body: string; dir: string }
export interface WorkflowStep { title: string; prompt: string }
export interface WorkflowSpec { name: string; description: string; steps: WorkflowStep[] }

function slug(name: string): string {
  return name.trim().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'untitled';
}

export function skillsRoot(root: string): string { return join(root, 'skills'); }
export function workflowsRoot(root: string): string { return join(root, 'workflows'); }

/** 读取工作区里所有已装技能（SKILL.md 头部的 name/description 可选，缺省用目录名） */
export function loadSkills(root: string): SkillDoc[] {
  const dir = skillsRoot(root);
  if (!existsSync(dir)) return [];
  const out: SkillDoc[] = [];
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const file = join(dir, ent.name, 'SKILL.md');
    if (!existsSync(file)) continue;
    const raw = readFileSync(file, 'utf8');
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
    const meta: Record<string, string> = {};
    if (m?.[1]) {
      for (const line of m[1].split(/\r?\n/)) {
        const k = line.indexOf(':');
        if (k > 0) meta[line.slice(0, k).trim()] = line.slice(k + 1).trim();
      }
    }
    const body = m ? raw.slice(m[0].length) : raw;
    out.push({ name: meta.name || ent.name, description: meta.description || '', body, dir: join(dir, ent.name) });
  }
  return out;
}

export function saveSkill(root: string, name: string, description: string, body: string): string {
  const dir = join(skillsRoot(root), slug(name));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'SKILL.md');
  writeFileSync(file, '---\nname: ' + name + '\ndescription: ' + description.replace(/\r?\n/g, ' ') + '\n---\n\n' + body + '\n', 'utf8');
  return file;
}

export function loadWorkflows(root: string): WorkflowSpec[] {
  const dir = workflowsRoot(root);
  if (!existsSync(dir)) return [];
  const out: WorkflowSpec[] = [];
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    try {
      const wf = JSON.parse(readFileSync(join(dir, name), 'utf8')) as WorkflowSpec;
      if (wf && typeof wf.name === 'string' && Array.isArray(wf.steps)) out.push(wf);
    } catch {
      // 坏文件跳过，不让一条脏数据毁掉整个工作流列表
    }
  }
  return out;
}

export function saveWorkflow(root: string, wf: WorkflowSpec): string {
  const dir = workflowsRoot(root);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, slug(wf.name) + '.json');
  writeFileSync(file, JSON.stringify(wf, null, 2), 'utf8');
  return file;
}