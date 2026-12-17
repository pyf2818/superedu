/** 元信息路由：健康检查、工具清单、模型清单（前端设置页直接消费） */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CapabilityCatalog, RiskLevel } from '../../../../packages/sdk/src/index.ts';
import type { Router } from '../http/router.ts';
import { sendJson } from '../http/respond.ts';
import type { Runtime } from '../../../../agent-runtime/src/index.ts';
import type { Identity } from '../auth/service.ts';
import type { KnowledgeService } from '../kb/service.ts';
import { probeBrowser } from '../../../../agent-runtime/src/tools/browser/cdp.ts';
import { isAgentPlatform, profileNote, profileOf } from '../../../../agent-runtime/src/tools/profiles.ts';
import { computerAgentStatus } from '../channels/computer.ts';

/** 版本号：从根 package.json 读一次，健康检查对外报版本但不回显任何本机路径 */
const API_VERSION: string = (() => {
  try {
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
})();

/** 审批分级（与 policy/levels.ts 同源口径）：面板解释「为什么要先问我」时直接引用 */
const LEVELS: Array<{ level: RiskLevel; label: string; confirm: boolean }> = [
  { level: 'L0', label: '只读观察', confirm: false },
  { level: 'L1', label: '工作区内生成/写入', confirm: false },
  { level: 'L2', label: '跨界动作（可自动审核）', confirm: false },
  { level: 'L3', label: '高风险：对外提交/真实桌面', confirm: true },
  { level: 'L4', label: '破坏性动作', confirm: false },
];

/** 浏览器通道探测一次缓存 30 秒：能力面板会被频繁打开，但状态又必须是真的 */
let browserProbe: { at: number; ready: boolean; version: string } | null = null;
async function browserState(): Promise<{ ready: boolean; version: string }> {
  const now = Date.now();
  if (browserProbe && now - browserProbe.at < 30_000) return browserProbe;
  try {
    const probe = await probeBrowser();
    browserProbe = { at: now, ready: Boolean(probe.binary), version: probe.version ?? '' };
  } catch {
    browserProbe = { at: now, ready: false, version: '' };
  }
  return browserProbe;
}

export function registerMetaRoutes(
  router: Router,
  runtime: Runtime,
  kb: KnowledgeService,
  workspaceOf?: (identity: Identity | null) => string,
): void {
  router.get('/api/v1/health', ({ res }) => {
    const model = runtime.modelState();
    // 健康检查是公开接口：只回「活着 + 版本 + 能力就绪」这类事实，
    // 不回显工作区绝对路径（那是部署细节，泄露出去等于把本机目录结构写给任何能访问接口的人）
    sendJson(res, 200, {
      ok: true,
      version: API_VERSION,
      uptimeSeconds: Math.round(process.uptime()),
      model: model.label,
      // 只报「有没有可用模型」这一件事实：界面据此决定放不放行，而不是靠猜
      modelState: { ready: model.ready, label: model.label, hint: model.hint },
      kb: kb.stats(),
    });
  }, { public: true });

  // 工作区标签：按调用者真实落盘目录给出，游客看到的也是自己的目录，不能含糊成主工作区
  router.get('/api/v1/meta/workspace', ({ res, identity }) => {
    sendJson(res, 200, {
      workspace: workspaceOf ? workspaceOf(identity) : runtime.workspaceRoot,
      trial: Boolean(identity?.guest),
    });
  });

  // 能力目录按 Agent 分：同一份内核，不同任务给不同工具集；界面不新增入口，只传 platform
  router.get('/api/v1/meta/capabilities', async ({ res, query }) => {
    const requested = query.get('platform') ?? undefined;
    if (requested && !isAgentPlatform(requested)) {
      sendJson(res, 400, { ok: false, error: 'bad_platform', message: '未知 Agent：' + requested });
      return;
    }
    const profile = profileOf(requested);
    const groups = runtime.catalogGroups(profile.key);
    const total = groups.reduce((sum, group) => sum + group.items.length, 0);
    const browser = await browserState();
    const computer = await computerAgentStatus().catch(() => ({ state: 'not_configured' as const }));
    const compReady = computer.state === 'ready';
    const payload: CapabilityCatalog = {
      groups,
      total,
      platform: profile.key,
      profile: { key: profile.key, label: profile.label, task: profile.task, note: profile.note },
      channel: {
        computer: compReady ? 'connected' : 'not_connected',
        browser: browser.ready ? 'connected' : 'not_connected',
        note: (compReady ? '本机桌面控制代理已连接（受控授权可用）；' : '本机桌面控制代理未连接（仅做规划与观察）；')
          + (browser.ready ? '浏览器通道已就绪：' + browser.version : '未检测到可驱动的浏览器'),
      },
      levels: LEVELS,
      note: profileNote(profile.key),
    };
    sendJson(res, 200, payload);
  });

  router.get('/api/v1/tools', ({ res, query }) => {
    const requested = query.get('platform') ?? undefined;
    if (requested && !isAgentPlatform(requested)) {
      sendJson(res, 400, { ok: false, error: 'bad_platform', message: '未知 Agent：' + requested });
      return;
    }
    sendJson(res, 200, { items: runtime.tools(requested ? profileOf(requested).key : undefined) });
  });

  router.get('/api/v1/models', ({ res }) => {
    const state = runtime.modelState();
    sendJson(res, 200, { active: state.label, ready: state.ready, hint: state.hint, items: runtime.models() });
  });

  router.get('/api/v1/routes', ({ res }) => {
    sendJson(res, 200, { items: router.routes() });
  });
}
