/**
 * Agent 档案接口：灵魂设定按「账号 + 平台」隔离落盘；记忆与经验读取内核同一份存储。
 * 读写灵魂的实现只有运行时那一份（memory/profile-files.ts），这里的预览与模型实际注入因此不会是两套。
 */
import type { Runtime } from '../../../../agent-runtime/src/index.ts';
import { readAgentSoul, writeAgentSoul } from '../../../../agent-runtime/src/memory/profile-files.ts';
import { loadSkills, loadWorkflows } from '../../../../agent-runtime/src/tools/skills-store.ts';
import type { AgentMindRecord, MindPlatform } from '../../../../packages/sdk/src/index.ts';
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';

const PLATFORMS: MindPlatform[] = ['teaching', 'office', 'competition', 'study', 'general'];
const TURN_SUMMARY_MAX = 180;
const TURN_TITLE_MAX = 100;

/** 工作区里真实沉淀的技能与工作流：由 Agent 调 skill.save / workflow.save 落盘，这里只读回 */
function libraryOf(root: string): { skills: AgentMindRecord['skills']; workflows: AgentMindRecord['workflows'] } {
  return {
    skills: loadSkills(root).map((s) => ({ id: s.name, name: s.name, desc: s.description, prompt: s.body })),
    workflows: loadWorkflows(root).map((w) => ({
      id: w.name, name: w.name, goal: w.description, steps: w.steps.map((s) => s.title + '：' + s.prompt),
    })),
  };
}

function clean(text: unknown, max: number): string {
  return String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

export function registerAgentMindRoutes(router: Router, runtime: Runtime, root: string): void {
  /** 读出某个账号在某个平台的档案；平台不合法或未登录时已经写好 404，返回 null */
  function read(ctx: { identity: { userId: string } | null; params: Record<string, string>; res: import('node:http').ServerResponse }): AgentMindRecord | null {
    const platform = String(ctx.params.platform) as MindPlatform;
    if (!ctx.identity || !PLATFORMS.includes(platform)) {
      sendJson(ctx.res, 404, { error: 'not_found', message: 'Agent 档案不存在' });
      return null;
    }
    const memory = runtime.memory(ctx.identity.userId);
    const library = libraryOf(runtime.workspaceRoot);
    return {
      platform,
      soul: readAgentSoul(root, ctx.identity.userId, platform),
      skills: library.skills,
      workflows: library.workflows,
      // 长期记忆按账号存储、各 Agent 共用：在哪个 Agent 里记下的，换个 Agent 仍然记得
      memories: memory.all().map((m) => ({ id: m.id, at: m.updatedAt, title: m.key, summary: m.text, kind: m.kind })),
      experiences: memory.experience.all()
        .filter((e) => e.signature.startsWith(platform + ':'))
        .map((e) => ({ id: e.id, at: e.updatedAt, text: e.text, strength: e.strength })),
    };
  }

  function view(ctx: Parameters<typeof read>[0]): { mind: AgentMindRecord } | null {
    const mind = read(ctx);
    return mind ? { mind } : null;
  }

  router.post('/api/v1/agent-minds/:platform/remember', async (ctx) => {
    const mind = read(ctx);
    if (!mind || !ctx.identity) return;
    const body = await readBody(ctx.req);
    const summary = clean(body.summary, TURN_SUMMARY_MAX);
    if (!summary) {
      sendJson(ctx.res, 400, { error: 'empty_memory', message: '记忆内容不能为空' });
      return;
    }
    // 标题作为去重键：同一句话的后续对话只保留最新结论，不让记忆无限膨胀
    runtime.memory(ctx.identity.userId).remember({ text: summary, kind: 'fact', key: 'turn:' + clean(body.title, TURN_TITLE_MAX), source: mind.platform });
    const latest = view(ctx);
    if (latest) sendJson(ctx.res, 200, latest);
  });

  router.post('/api/v1/agent-minds/:platform/forget', async (ctx) => {
    const mind = read(ctx);
    if (!mind || !ctx.identity) return;
    const body = await readBody(ctx.req);
    const ok = runtime.memory(ctx.identity.userId).forget(asString(body.id));
    sendJson(ctx.res, ok ? 200 : 404, { ok });
  });

  router.get('/api/v1/agent-minds/:platform', (ctx) => {
    const result = view(ctx);
    if (result) sendJson(ctx.res, 200, result);
  });

  router.post('/api/v1/agent-minds/:platform', async (ctx) => {
    const mind = read(ctx);
    if (!mind || !ctx.identity) return;
    const body = await readBody(ctx.req);
    const soulBody = (body.soul ?? {}) as Record<string, unknown>;
    const soul = writeAgentSoul(root, ctx.identity.userId, mind.platform, {
      enabled: soulBody.enabled !== false,
      role: asString(soulBody.role),
      scope: asString(soulBody.scope),
      abilities: asString(soulBody.abilities),
      style: asString(soulBody.style),
      boundary: asString(soulBody.boundary),
    });
    sendJson(ctx.res, 200, { mind: { ...mind, soul } });
  });

  router.get('/api/v1/agent-minds/:platform/context', (ctx) => {
    const mind = read(ctx);
    if (!mind || !ctx.identity) return;
    sendJson(ctx.res, 200, {
      text: runtime.memoryHub.compose(ctx.identity.userId, asString(ctx.query.get('prompt')), runtime.workspaceRoot, mind.platform),
    });
  });
}
