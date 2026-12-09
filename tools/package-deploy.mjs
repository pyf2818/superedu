/**
 * 私有化部署包生成器：把「源码 + 三端构建产物 + 部署脚本 + 手册」打成离线 zip，并给出 SHA-256 校验值。
 * 用法：node tools/package-deploy.mjs
 * 产物：deploy/dist/superedu-<version>-<date>.zip 与同名 .sha256
 * 前置：先 npm run build（缺 dist 会直接报错，而不是打出一个跑不起来的包）
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const OUT = join(ROOT, 'deploy', 'dist');
const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
const name = 'superedu-' + version + '-' + stamp;
const stage = join(OUT, name);
const zip = join(OUT, name + '.zip');

const REQUIRED = [
  'apps/teacher-web/dist/index.html',
  'apps/student-web/dist/index.html',
  'apps/admin-web/dist/index.html',
  'services/api/src/server.ts',
  'deploy/start.mjs',
  'tools/serve-dist.mjs',
];
const missing = REQUIRED.filter((p) => !existsSync(join(ROOT, p)));
if (missing.length) {
  console.error('缺少必要文件，先执行 npm run build：\n  - ' + missing.join('\n  - '));
  process.exit(1);
}

/** 进包目录：只放运行与交付必需项；排除依赖、临时数据、工作区与历史产物 */
const INCLUDE = [
  'package.json',
  'README.md',
  'services',
  'agent-runtime',
  'packages',
  'tools/serve-dist.mjs',
  'deploy/start.mjs',
  'deploy/Dockerfile',
  'deploy/docker-compose.yml',
  'deploy/.env.example',
  'deploy/README.md',
  'docs',
];
const APPS = ['teacher-web', 'student-web', 'admin-web'];
const EXCLUDE_DIRS = new Set(['node_modules', 'dist', '.vite', 'temp', '.tmp', '.superedu-workspace', '.data', 'generated']);

rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

function copy(rel) {
  const from = join(ROOT, rel);
  if (!existsSync(from)) return;
  const to = join(stage, rel);
  cpSync(from, to, {
    recursive: true,
    filter: (src) => {
      const base = src.split(/[\\/]/).pop() ?? '';
      if (EXCLUDE_DIRS.has(base)) return false;
      return true;
    },
  });
}

for (const rel of INCLUDE) copy(rel);
for (const app of APPS) {
  const dist = join(ROOT, 'apps', app, 'dist');
  if (!existsSync(dist)) continue;
  cpSync(dist, join(stage, 'apps', app, 'dist'), { recursive: true });
}

/** 校验清单：逐文件 SHA-256，交付时可按清单复算 */
const files = [];
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else files.push(full);
  }
}
walk(stage);
const manifest = files
  .map((f) => createHash('sha256').update(readFileSync(f)).digest('hex') + '  ' + relative(stage, f).replace(/\\/g, '/'))
  .sort();
writeFileSync(join(stage, 'SHA256SUMS.txt'), manifest.join('\n') + '\n', 'utf8');

/** 用系统自带 Compress-Archive 打包，避免为一次性动作引入第三方依赖 */
rmSync(zip, { recursive: true, force: true });
const ps = spawnSync('powershell', ['-NoProfile', '-Command',
  'Compress-Archive -Path "' + stage + '" -DestinationPath "' + zip + '" -CompressionLevel Optimal -Force'], { encoding: 'utf8' });
if (ps.status !== 0) {
  console.error('打包失败：' + (ps.stderr || ps.stdout));
  process.exit(1);
}

const bytes = statSync(zip).size;
const sha = createHash('sha256').update(readFileSync(zip)).digest('hex');
writeFileSync(zip + '.sha256', sha + '  ' + name + '.zip\n', 'utf8');

console.log('部署包：' + relative(ROOT, zip));
console.log('大小：' + (bytes / 1024 / 1024).toFixed(2) + ' MB  文件数：' + files.length);
console.log('SHA-256：' + sha);
console.log('校验清单：SHA256SUMS.txt（包内）与 ' + name + '.zip.sha256（包外）');