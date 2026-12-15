/**
 * 系统自检：把「能不能用」拆成一条条可核对的事实，每条都给结论与下一步。
 *
 * 口径：
 *  - 只做只读检查，不改任何配置、不发起业务写操作；
 *  - 检查不通就说不通，不给「建议关注」这类空话；
 *  - 涉及密钥的检查只报「有没有」，不报内容。
 */
import { accessSync, constants, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Router } from '../http/router.ts';
import type { Runtime } from '../../../../agent-runtime/src/index.ts';
import { sendJson } from '../http/respond.ts';
import { scopedOrReject } from '../http/identity.ts';
import { computerAgentStatus } from '../channels/computer.ts';
import { listVersions } from './settings-history.ts';
import { loadPrefs, readSecrets, viewerOf, type Role } from './settings-prefs.ts';
import { routingProfiles } from './settings-routing.ts';
import { wallpaperCss } from './settings-appearance.ts';

export interface DiagCheck {
  id: string;
  label: string;
  status: 'ok' | 'warn' | 'error' | 'skipped';
  detail: string;
  fix?: string;
}

export interface DiagReport {
  checks: DiagCheck[];
  summary: { ok: number; warn: number; error: number; skipped: number };
  verdict: 'healthy' | 'degraded' | 'broken';
  ranAt: string;
  note: string;
}

function writable(dir: string): boolean {
  try {
    accessSync(dir, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/** 目录体积概览：只报文件数与字节数，不列具体文件，避免把工作区内容泄露到诊断接口 */
function dirStats(dir: string): { files: number; bytes: number } {
  try {
    let files = 0;
    let bytes = 0;
    for (const name of readdirSync(dir)) {
      try {
        const stat = statSync(join(dir, name));
        if (stat.isFile()) {
          files += 1;
          bytes += stat.size;
        }
      } catch {
        continue;
      }
    }
    return { files, bytes };
  } catch {
    return { files: 0, bytes: 0 };
  }
}

export async function runDiagnostics(
  runtime: Runtime,
  workspaceRoot: string,
  role: Role,
  userId: string,
  env: Record<string, string | undefined>,
): Promise<DiagReport> {
  const checks: DiagCheck[] = [];
  const prefs = loadPrefs(workspaceRoot, role, userId);
  const secrets = readSecrets(workspaceRoot);

  // 1. 主模型档案
  if (prefs.model.baseUrl && prefs.model.model) {
    checks.push({
      id: 'model-profile', label: '对话模型档案', status: 'ok',
      detail: '已配置：' + prefs.model.model + ' @ ' + prefs.model.baseUrl,
    });
  } else {
    checks.push({
      id: 'model-profile', label: '对话模型档案', status: 'error',
      detail: '尚未填写模型名或接口地址。',
      fix: '到「模型与算力」填入接口地址与模型名，保存后重启后端服务。',
    });
  }

  // 2. 密钥
  if (secrets[userId]) {
    checks.push({ id: 'model-key', label: '对话模型密钥', status: 'ok', detail: '已保存（只上行、不下行，界面只见掩码）。' });
  } else if (prefs.model.kind === 'local') {
    checks.push({ id: 'model-key', label: '对话模型密钥', status: 'skipped', detail: '本机模型不需要密钥。' });
  } else {
    checks.push({
      id: 'model-key', label: '对话模型密钥', status: 'warn',
      detail: '没有保存密钥，云端模型会拒绝请求。',
      fix: '到「模型与算力」保存密钥；本机自建模型可留空。',
    });
  }

  // 3. 当前进程是否真的有可用模型
  const modelState = runtime.modelState();
  if (modelState.ready) {
    checks.push({ id: 'model-live', label: '当前生效模型', status: 'ok', detail: '已就绪：' + modelState.label });
  } else {
    checks.push({
      id: 'model-live', label: '当前生效模型', status: 'error',
      detail: modelState.hint || '当前进程没有可用模型，任务无法执行。',
      fix: '保存模型配置后重启后端服务（npm run dev:api）让配置生效。',
    });
  }

  // 4. 能力位路由
  const routes = routingProfiles(prefs.routing);
  if (routes.length) {
    checks.push({
      id: 'routing', label: '能力位路由', status: 'ok',
      detail: '已单独指派 ' + routes.length + ' 个能力位：' + routes.map((r) => r.capability).join('、'),
    });
  } else {
    checks.push({
      id: 'routing', label: '能力位路由', status: 'skipped',
      detail: '所有能力位都跟随主模型（这是默认做法，不影响使用）。',
      fix: '需要不同任务走不同模型时，到「模型与算力 → 能力位路由」单独指派。',
    });
  }

  // 5. 生图模型
  if (!prefs.image.enabled) {
    checks.push({
      id: 'image-model', label: '生图模型', status: 'skipped',
      detail: '未启用：课件插图与示意图相关工具会明确报「未配置」。',
      fix: '需要出图时到「模型与算力」启用生图模型并填写接口地址。',
    });
  } else if (prefs.image.baseUrl && prefs.image.model) {
    checks.push({
      id: 'image-model', label: '生图模型', status: 'ok',
      detail: '已启用：' + prefs.image.model + ' @ ' + prefs.image.baseUrl,
    });
  } else {
    checks.push({
      id: 'image-model', label: '生图模型', status: 'warn',
      detail: '已启用但接口地址或模型名不完整。',
      fix: '补齐生图接口地址与模型名。',
    });
  }

  // 6. 壁纸
  const css = wallpaperCss(prefs.appearance?.wallpaper ?? { mode: 'none', preset: 'none', url: '', dim: 0 });
  checks.push({
    id: 'wallpaper', label: '壁纸', status: 'ok',
    detail: css ? '已设置壁纸（预设或自定义图片）。' : '未设置壁纸，使用纯色背景。',
  });

  // 7. 本机代理（电脑控制通道）
  const agent = await computerAgentStatus(env);
  if (agent.state === 'ready') {
    checks.push({
      id: 'local-agent', label: '本机代理（电脑控制）', status: 'ok',
      detail: agent.message || '代理在线。',
    });
  } else if (agent.state === 'agent_stopped') {
    checks.push({
      id: 'local-agent', label: '本机代理（电脑控制）', status: 'warn',
      detail: agent.message,
      fix: '在教师机恢复代理服务后再试。',
    });
  } else {
    checks.push({
      id: 'local-agent', label: '本机代理（电脑控制）', status: 'skipped',
      detail: agent.message,
      fix: '只有需要操控本机时才需要它：node services/local-agent/src/main.ts',
    });
  }

  // 8. 工作区可写
  const artifactsDir = join(workspaceRoot, 'artifacts');
  if (!existsSync(artifactsDir)) {
    checks.push({
      id: 'workspace', label: '工作区产物目录', status: 'warn',
      detail: '产物目录还不存在（首次产出时会自动创建）。',
    });
  } else if (!writable(artifactsDir)) {
    checks.push({
      id: 'workspace', label: '工作区产物目录', status: 'error',
      detail: '产物目录不可写，Agent 任务将无法落盘。',
      fix: '检查目录权限，或到「通用」重新绑定一个可写的工作区。',
    });
  } else {
    const stats = dirStats(artifactsDir);
    checks.push({
      id: 'workspace', label: '工作区产物目录', status: 'ok',
      detail: '可写；现有产物 ' + stats.files + ' 个（' + Math.round(stats.bytes / 1024) + 'KB）。',
    });
  }

  // 9. 偏好与版本历史
  const versions = listVersions(workspaceRoot, userId);
  checks.push({
    id: 'history', label: '设置版本历史', status: 'ok',
    detail: '保留 ' + versions.length + ' 条（最多 20 条），可回滚到任意一条。',
  });

  const summary = {
    ok: checks.filter((c) => c.status === 'ok').length,
    warn: checks.filter((c) => c.status === 'warn').length,
    error: checks.filter((c) => c.status === 'error').length,
    skipped: checks.filter((c) => c.status === 'skipped').length,
  };
  const verdict = summary.error > 0 ? 'broken' : summary.warn > 0 ? 'degraded' : 'healthy';
  return {
    checks,
    summary,
    verdict,
    ranAt: new Date().toISOString(),
    note: '自检只读：不改配置、不发业务请求。密钥只报「有没有」，不报内容。',
  };
}

export function registerSettingsDiagnoseRoutes(
  router: Router,
  runtime: Runtime,
  workspaceRoot: string,
  env: Record<string, string | undefined>,
): void {
  router.get('/api/v1/settings/diagnose', async ({ res, identity }) => {
    const scope = scopedOrReject(identity, res, { role: null });
    if (!scope) return;
    const viewer = viewerOf(scope.identity, res);
    if (!viewer) return;
    const report = await runDiagnostics(runtime, workspaceRoot, viewer.role, viewer.userId, env);
    sendJson(res, 200, report);
  });
}
