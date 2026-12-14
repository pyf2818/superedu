/**
 * 私有化 / 单机部署启动器：一个进程拉起「接口 + 三端静态站点」，不依赖 nginx 与外部进程管理器。
 * 用法：
 *   node deploy/start.mjs
 * 端口（可用环境变量覆盖）：SUPEREDU_PORT=8787、TEACHER=5181、STUDENT=5182、ADMIN=5183
 * 设计取舍：三端是纯静态构建产物 + 同源 /api 代理，因此不需要额外容器，也不需要 CORS 放行。
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { accessUrls, logAccess } from '../services/api/src/http/lan.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const apiPort = Number(process.env.SUPEREDU_PORT ?? 8787);
const legacyPort = Number(process.env.SUPEREDU_CHANNEL_PORT ?? 0);

const sites = [
  { label: '教师端', dir: 'apps/teacher-web/dist', port: Number(process.env.SUPEREDU_TEACHER_PORT ?? 5181) },
  { label: '学生端', dir: 'apps/student-web/dist', port: Number(process.env.SUPEREDU_STUDENT_PORT ?? 5182) },
  { label: '管理端', dir: 'apps/admin-web/dist', port: Number(process.env.SUPEREDU_ADMIN_PORT ?? 5183) },
];

const missing = sites.filter((s) => !existsSync(join(root, s.dir, 'index.html')));
if (missing.length) {
  console.error('缺少前端构建产物：' + missing.map((s) => s.dir).join(', '));
  console.error('请先在源码目录执行 npm run build，或用 tools/package-deploy.mjs 生成已构建的部署包。');
  process.exit(1);
}

const children = [];
function launch(label, script, args, extraEnv = {}) {
  const child = spawn(process.execPath, [join(root, script), ...args], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  });
  child.on('exit', (code) => {
    console.error('[' + label + '] 退出，code=' + code);
    shutdown(code ?? 1);
  });
  children.push(child);
  return child;
}

let closing = false;
function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  for (const child of children) {
    try {
      child.kill();
    } catch {
      /* 已退出 */
    }
  }
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

async function waitHealth(timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch('http://127.0.0.1:' + apiPort + '/api/v1/health');
      if (res.ok) return await res.json();
    } catch {
      /* 尚未就绪 */
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return null;
}

console.log('[superedu] 工作区：' + (process.env.SUPEREDU_WORKSPACE ?? join(root, '.superedu-workspace')));
launch('api', 'services/api/src/server.ts', [], { SUPEREDU_PORT: String(apiPort) });

const health = await waitHealth();
if (!health) {
  console.error('[superedu] 接口未在 30 秒内就绪，请检查端口 ' + apiPort + ' 是否被占用');
  shutdown(1);
}
console.log('[superedu] 接口就绪：model=' + health.model + ' kb=' + JSON.stringify(health.kb));

for (const site of sites) {
  launch(site.label, 'tools/serve-dist.mjs', [site.dir, String(site.port)], {
    SUPEREDU_PROXY: 'http://127.0.0.1:' + apiPort,
  });
  logAccess('superedu', site.label, site.port);
}
if (legacyPort) console.log('[superedu] 兼容端口：' + legacyPort);
const lan = accessUrls(apiPort).slice(1);
if (lan.length) {
  console.log('[superedu] 把上面的「局域网」地址发给老师与学生；本机端口未放行时先在防火墙放行 TCP ' +
    [apiPort, ...sites.map((s) => s.port)].join('/'));
} else {
  console.log('[superedu] 未检测到局域网 IPv4：确认这台机器已接入校内网（或设置 SUPEREDU_HOST 指定网卡）');
}
console.log('[superedu] 启动完成；Ctrl+C 结束全部子进程');