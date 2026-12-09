/**
 * 架构边界守卫：防止「哪都能 import 哪」导致的耦合失控。
 * 规则：
 *  R1 应用之间禁止互相引用（apps/a 不得 import apps/b）
 *  R2 包不得反向依赖应用（packages/* 不得 import apps/*）
 *  R3 同一应用内禁止跨 feature 直接引用（features/x 不得 import features/y，共享逻辑下沉到 shared/）
 *  R4 禁止深链到其他包内部（如 @superedu/ui/src/... ，只能从其入口 index 引用）
 *  R5 feature 内部超过 6 个文件时必须再分子目录（防止单目录堆积）
 *  R6 内核不得依赖上层：agent-runtime/src/core/pi-* 不得 import 工具实现/服务/应用（内核可被单独替换）
 *  R7 前端保持平面：apps 与 packages/ui/src 不得 import vant/pinia/vuex（设计目标是自有平面组件，不引组件库与全局状态库）
 */
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, relative, dirname, resolve } from 'node:path';

const ROOT = process.cwd();
const IGNORE = new Set(['node_modules', 'dist', 'generated', '.vite']);
const problems = [];

function walk(dir, out = []) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) { if (!IGNORE.has(e.name)) walk(full, out); }
    else if (/\.(ts|vue|mjs|js)$/.test(e.name)) out.push(full);
  }
  return out;
}

function imports(file) {
  const src = readFileSync(file, 'utf8');
  return Array.from(src.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)).map((m) => m[1]);
}

// R3：feature 内部可自由分层，但不允许跳到其他 feature（shared/app/assets 视为共享层）
function isCrossFeatureRef(appName, file, spec, feature) {
  if (!spec.startsWith('..')) return false;
  const upTarget = spec.replace(/^(\.\.\/)+/, '').split('/')[0];
  if (['shared', 'app', 'assets'].includes(upTarget)) return false;
  const featureRoot = join(ROOT, 'apps', appName, 'src', 'features', feature);
  return !resolve(dirname(file), spec).startsWith(featureRoot);
}

const srcFiles = walk(join(ROOT, 'apps')).concat(walk(join(ROOT, 'packages')));
for (const file of srcFiles) {
  const rel = relative(ROOT, file).replace(/\\/g, '/');
  const isApp = rel.startsWith('apps/');
  const appName = isApp ? rel.split('/')[1] : null;
  const featMatch = rel.match(/^apps\/[^/]+\/src\/features\/([^/]+)\//);
  for (const spec of imports(file)) {
    if (isApp && spec.includes('apps/')) {
      const target = spec.split('apps/')[1].split('/')[0];
      if (target !== appName) problems.push(rel + ' → R1 跨应用引用: ' + spec);
    }
    if (!isApp && spec.includes('apps/')) problems.push(rel + ' → R2 包反向依赖应用: ' + spec);
    if (featMatch && isCrossFeatureRef(appName, file, spec, featMatch[1])) {
      problems.push(rel + ' → R3 跨 feature 引用: ' + spec);
    }
    if (/@superedu\/[a-z-]+\/src\//.test(spec)) problems.push(rel + ' → R4 深链包内部: ' + spec);
  }
}

for (const app of readdirSync(join(ROOT, 'apps'))) {
  const featRoot = join(ROOT, 'apps', app, 'src', 'features');
  let feats = [];
  try { feats = readdirSync(featRoot, { withFileTypes: true }).filter((e) => e.isDirectory()); } catch { continue; }
  for (const f of feats) {
    const dir = join(featRoot, f.name);
    const direct = readdirSync(dir).filter((n) => statSync(join(dir, n)).isFile());
    const subDirs = readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory());
    if (direct.length > 6 && subDirs.length === 0) {
      problems.push('apps/' + app + '/src/features/' + f.name + ' → R5 目录堆积(' + direct.length + ' 个文件)，请拆分子目录');
    }
  }
}

// R6：纯内核（循环/类型/轮次）只认类型与回调解约，不得反向依赖工具实现、服务与前端；
// 适配层 pi-adapter.ts / kernel-pi.ts 是唯一接缝，允许认识 ToolSpec 与注册表——接缝之外再有依赖就是设计跑偏。
const KERNEL_FILES = ['pi-loop.ts', 'pi-types.ts', 'pi-turn.ts']
  .map((name) => join(ROOT, 'agent-runtime', 'src', 'core', name));
for (const file of KERNEL_FILES) {
  const rel = relative(ROOT, file).replace(/\\/g, '/');
  for (const spec of imports(file)) {
    const bad = /(^|\/)tools\//.test(spec) || spec.includes('services/') || spec.includes('/apps/') || spec.includes('packages/ui');
    if (bad) problems.push(rel + ' → R6 内核反向依赖: ' + spec);
  }
}

// R7：前端不得引入组件库/全局状态库（平面化是设计约束，不是口味偏好）
const UI_FILES = walk(join(ROOT, 'apps')).concat(walk(join(ROOT, 'packages', 'ui', 'src')));
for (const file of UI_FILES) {
  const rel = relative(ROOT, file).replace(/\\/g, '/');
  if (!rel.startsWith('apps/') && !rel.startsWith('packages/ui/src/')) continue;
  for (const spec of imports(file)) {
    if (['vant', 'pinia', 'vuex'].includes(spec)) problems.push(rel + ' → R7 引入组件库/状态库: ' + spec);
  }
}

if (problems.length) {
  console.error('✗ 架构边界检查未通过：');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log('✓ 架构边界检查通过（R1–R7）');
