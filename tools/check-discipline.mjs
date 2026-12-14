/**
 * 工程纪律的可执行版：docs/agent.md 里的每条纪律都对应这里的一条检查（编号必须一一对应）。
 * 纪律不写成脚本就只是口号；脚本不写清编号就没人知道它对应哪条约定。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createToolRegistry } from '../agent-runtime/src/tools/registry.ts';
import { buildCatalog } from '../agent-runtime/src/tools/catalog.ts';
import { classify } from '../agent-runtime/src/policy/levels.ts';

const ROOT = process.cwd();
const RULE_IDS = ['D1', 'D2', 'D3', 'D4', 'D5'];
const problems = [];
const notes = [];

function walk(dir, ext, out = []) {
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (['node_modules', 'dist', '.git', 'generated', '.tmp'].includes(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, ext, out);
    else if (ext.some((suffix) => entry.name.endsWith(suffix))) out.push(full);
  }
  return out;
}

const codeFiles = [
  ...walk(join(ROOT, 'agent-runtime', 'src'), ['.ts']),
  ...walk(join(ROOT, 'services'), ['.ts']),
  ...walk(join(ROOT, 'packages'), ['.ts', '.vue']),
  ...walk(join(ROOT, 'tools'), ['.mjs']),
];

// D1：每个动作都必须能被调用者看懂，也必须已登记风险级——未登记的工具按 L2 兜底，但要在目录里显式出现
const catalog = buildCatalog(createToolRegistry().specs());
for (const item of catalog) {
  if (!item.reason || item.reason.trim().length < 4) problems.push('D1 工具缺少风险说明：' + item.name);
  const spec = createToolRegistry().specs().find((s) => s.name === item.name);
  if (spec && spec.description.trim().length < 6) problems.push('D1 工具说明过短：' + item.name);
  if (!item.desc || item.desc.trim().length < 6) problems.push('D1 能力缺少一句话说明：' + item.name);
  if (!item.label || item.label === '其他能力') problems.push('D1 能力缺少中文名：' + item.name);
}
notes.push('D1 动作 ' + catalog.length + ' 个，均有说明与风险级（未登记按 ' + classify('unknown.tool', {}).level + ' 兜底）');

// D2：内核只通过事件总线对外说话，不允许悄悄 console——否则前端永远看不到这段"黑箱"
const coreFiles = walk(join(ROOT, 'agent-runtime', 'src', 'core'), ['.ts']);
for (const file of coreFiles) {
  const text = readFileSync(file, 'utf8');
  if (/console\.(log|info|debug|warn|error)/.test(text)) problems.push('D2 内核里出现 console：' + relative(ROOT, file).replace(/\\/g, '/'));
}
notes.push('D2 内核文件 ' + coreFiles.length + ' 个，无 console 直写');

// D3：门禁脚本必须在 package.json 里真实存在，不能只写在文档里
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const REQUIRED_SCRIPTS = ['typecheck', 'typecheck:core', 'lint', 'check:size', 'check:arch', 'smoke:api', 'test:pi', 'test:catalog', 'test:render', 'smoke:kernel', 'check:discipline'];
for (const name of REQUIRED_SCRIPTS) {
  if (!pkg.scripts?.[name]) problems.push('D3 缺少门禁脚本：' + name);
}
notes.push('D3 关键门禁脚本 ' + REQUIRED_SCRIPTS.length + ' 个齐备');

// D4：源码里不得出现明文口令/密钥字面量（运行时源码严格；tools/ 下是冒烟测试数据，单独说明）
const SECRET_PATTERN = /(password|passwd|secret|apiKey|api_key|token)\s*[:=]\s*['"]([^'"\s]{8,})['"]/i;
const FIELD_NAMES = new Set(['password', 'token', 'secret', 'apikey', 'api_key', 'passwd']);
let strictFiles = 0;
for (const file of codeFiles) {
  const rel = relative(ROOT, file).replace(/\\/g, '/');
  const isTestData = rel.startsWith('tools/');
  if (!isTestData) strictFiles += 1;
  const text = readFileSync(file, 'utf8');
  const match = text.match(SECRET_PATTERN);
  if (!match) continue;
  if (FIELD_NAMES.has(String(match[2]).toLowerCase())) continue; // 字段名（如 token: 'password'）不算凭据
  if (isTestData) {
    notes.push('D4 测试数据（允许）：' + rel);
    continue;
  }
  problems.push('D4 疑似明文凭据：' + rel + ' → ' + match[0].slice(0, 40));
}
notes.push('D4 严格扫描 ' + strictFiles + ' 个运行时源文件，未发现明文凭据');

// D5：待办欠账要可见——上限 20 条，超了说明有人在用 TODO 当设计文档
const todoHits = [];
for (const file of codeFiles) {
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, index) => {
    if (/\b(TODO|FIXME)\b/.test(line)) todoHits.push(relative(ROOT, file).replace(/\\/g, '/') + ':' + (index + 1));
  });
}
if (todoHits.length > 20) problems.push('D5 TODO/FIXME 超过 20 条（当前 ' + todoHits.length + '），请收敛或转成计划');
notes.push('D5 TODO/FIXME 当前 ' + todoHits.length + ' 条（上限 20）');

// 元检查：脚本里的规则编号必须与 docs/agent.md 声明的一一对应
const docPath = join(ROOT, 'docs', 'agent.md');
if (!statSync(docPath, { throwIfNoEntry: false })) {
  problems.push('M1 缺少 docs/agent.md：纪律没有书面出处');
} else {
  const doc = readFileSync(docPath, 'utf8');
  for (const id of RULE_IDS) {
    if (!new RegExp('\\b' + id + '\\b').test(doc)) problems.push('M1 docs/agent.md 缺少条款：' + id);
  }
  const declared = [...doc.matchAll(/\bD(\d+)\b/g)].map((m) => 'D' + m[1]);
  for (const id of new Set(declared)) {
    if (!RULE_IDS.includes(id)) problems.push('M1 文档声明了未被检查的条款：' + id);
  }
}

if (problems.length) {
  console.error('✗ 工程纪律检查未通过：');
  for (const item of problems) console.error('  - ' + item);
  process.exit(1);
}
console.log('✓ 工程纪律检查通过（D1–D5，编号与 docs/agent.md 对齐）');
for (const note of notes) console.log('  · ' + note);