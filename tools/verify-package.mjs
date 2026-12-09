/**
 * 部署包验收：把 zip 解到干净目录，用独立端口与临时工作区真跑一遍，验证「解压即用」。
 * 用法：node tools/verify-package.mjs [zip 路径]
 * 判据：接口健康检查 200、三端首页 200、账号登录 200、匿名读知识库 401；跑完杀掉整棵进程树。
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** 默认取 deploy/dist 下最新的 superedu-*.zip（包名带日期，不写死文件名） */
function newestZip(dir) {
  if (!existsSync(dir)) return join(dir, 'superedu-latest.zip');
  const zips = readdirSync(dir)
    .filter((f) => /^superedu-.*\.zip$/.test(f))
    .map((f) => join(dir, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return zips[0] ?? join(dir, 'superedu-latest.zip');
}

const zip = process.argv[2] ? resolve(process.argv[2]) : newestZip(resolve('deploy/dist'));
if (!existsSync(zip)) {
  console.error('找不到部署包：' + zip + '\n先执行 npm run package');
  process.exit(1);
}

const dest = resolve('deploy/dist/verify');
const expand = spawnSync('powershell', ['-NoProfile', '-Command',
  "if (Test-Path '" + dest + "') { Remove-Item -Recurse -Force '" + dest + "' }; Expand-Archive -Path '" + zip + "' -DestinationPath '" + dest + "' -Force"], { encoding: 'utf8' });
if (expand.status !== 0) {
  console.error('解压失败：' + (expand.stderr || expand.stdout));
  process.exit(1);
}

/** 包根目录名由打包脚本决定（superedu-<版本>-<日期>），这里按目录探测而不是写死 */
const roots = readdirSync(dest, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(dest, e.name));
const rootDir = roots.find((dir) => existsSync(join(dir, 'deploy', 'start.mjs'))) ?? dest;
const entry = join(rootDir, 'deploy', 'start.mjs');
if (!existsSync(entry)) {
  console.error('包内缺少 deploy/start.mjs（目录：' + rootDir + '）');
  process.exit(1);
}

const workspace = mkdtempSync(join(tmpdir(), 'superedu-verify-'));
const env = { ...process.env, SUPEREDU_PORT: '9787', SUPEREDU_TEACHER_PORT: '9581', SUPEREDU_STUDENT_PORT: '9582', SUPEREDU_ADMIN_PORT: '9583', SUPEREDU_WORKSPACE: workspace };
const child = spawn(process.execPath, [entry], { cwd: rootDir, env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
child.stdout.on('data', (b) => { log += String(b); });
child.stderr.on('data', (b) => { log += String(b); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const status = async (url, init) => {
  try {
    const res = await fetch(url, init);
    return res.status;
  } catch {
    return 0;
  }
};

let ok = false;
try {
  let health = null;
  for (let i = 0; i < 40; i += 1) {
    const res = await fetch('http://127.0.0.1:9787/api/v1/health').catch(() => null);
    if (res?.ok) { health = await res.json(); break; }
    await sleep(500);
  }
  await sleep(2000); // 静态站点在接口就绪后才拉起
  const teacher = await status('http://127.0.0.1:9581/');
  const student = await status('http://127.0.0.1:9582/');
  const admin = await status('http://127.0.0.1:9583/');
  const login = await status('http://127.0.0.1:9581/api/v1/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account: 'zhang.teacher', password: 'Teach@2026' }),
  });
  const anonKb = await status('http://127.0.0.1:9581/api/v1/kb/bases');
  console.log('health=' + (health ? 'ok model=' + health.model : 'FAILED') + ' 教师端=' + teacher + ' 学生端=' + student + ' 管理端=' + admin + ' 登录=' + login + ' 匿名读库=' + anonKb);
  ok = Boolean(health) && teacher === 200 && student === 200 && admin === 200 && login === 200 && anonKb === 401;
} finally {
  spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  await sleep(800);
  if (!ok) console.error('--- 启动器日志 ---\n' + log.split('\n').slice(0, 15).join('\n'));
}
console.log(ok ? 'VERIFY_OK' : 'VERIFY_FAIL');
process.exit(ok ? 0 : 1);