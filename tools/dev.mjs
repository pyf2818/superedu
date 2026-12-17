/**
 * 一条命令起全套本机环境：后端 + 教师端 + 学生端 + 管理端，日志打在同一个窗口。
 * 为什么不是 `npm run dev:api & npm run dev:teacher`：Windows 下两条命令就是两个黑窗口，
 * 关掉哪个都可能让「登录/游客入口」变成 500，而界面上看不出是后端没跑。
 * 这里统一收口：任一进程退出就整个停，Ctrl+C 也一起收摊。
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const isWin = process.platform === 'win32';
const node = process.execPath;
const vite = join('node_modules', 'vite', 'bin', 'vite.js');

if (!existsSync(vite)) {
  console.error('[dev] 先安装依赖：npm install');
  process.exit(1);
}

const targets = [
  { name: 'api', args: [join('services', 'api', 'src', 'server.ts')] },
  { name: 'teacher', args: [vite, '--config', join('apps', 'teacher-web', 'vite.config.ts')] },
  { name: 'student', args: [vite, '--config', join('apps', 'student-web', 'vite.config.ts')] },
  { name: 'admin', args: [vite, '--config', join('apps', 'admin-web', 'vite.config.ts')] },
];

/** 只起前端或只起后端：npm run dev -- api、npm run dev -- teacher */
const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const picked = only.length ? targets.filter((t) => only.includes(t.name)) : targets;
if (!picked.length) {
  console.error('[dev] 未知目标，可选：' + targets.map((t) => t.name).join(' / '));
  process.exit(1);
}

const children = [];
let stopping = false;

function stopAll(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null) continue;
    try {
      if (isWin) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else child.kill('SIGTERM');
    } catch {
      /* 进程已经没了就算了 */
    }
  }
  setTimeout(() => process.exit(code ?? 0), 300);
}

function line(name, chunk) {
  const text = chunk.toString('utf8');
  for (const row of text.split(/\r?\n/)) {
    if (row.trim()) console.log('[' + name.padEnd(7) + '] ' + row);
  }
}

console.log('[dev] 启动：' + picked.map((t) => t.name).join(' + '));
console.log('[dev] 教师端 http://localhost:5173 · 学生端 5174 · 管理端 5172 · 接口 8787');

for (const target of picked) {
  const child = spawn(node, target.args, { stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (chunk) => line(target.name, chunk));
  child.stderr.on('data', (chunk) => line(target.name, chunk));
  child.on('exit', (code) => {
    console.log('[dev] ' + target.name + ' 退出（code=' + code + '）');
    // 单个进程挂掉不连坐：前端留着，界面会用 503 的说明告诉操作者「后端没了」；要收摊请按 Ctrl+C
    if (target.name === 'api') {
      console.error('[dev] 后端已停：登录/游客入口会返回 503，重启后端用 npm run dev:api 或整体重跑 npm run dev');
    }
    if (children.every((c) => c.exitCode !== null)) stopAll(code ?? 0);
  });
  children.push(child);
}

process.on('SIGINT', () => {
  console.log('\n[dev] 收到 Ctrl+C，正在停止全部进程…');
  stopAll(0);
});
process.on('SIGTERM', () => stopAll(0));