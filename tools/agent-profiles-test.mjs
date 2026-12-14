/**
 * Agent 能力自测：后台能力是必备底座（每个 Agent 都有全套），差异只在默认推荐顺序与说明；
 * 同时验证没有为新能力新增导航入口。
 * 运行：node tools/agent-profiles-test.mjs
 */
import { readFileSync } from 'node:fs';
import { createToolRegistry } from '../agent-runtime/src/tools/registry.ts';
import { AGENT_PLATFORMS, MANDATORY_NOTE, focusToolsOf, profileOf } from '../agent-runtime/src/tools/profiles.ts';

let pass = 0;
const fails = [];
function ok(cond, name, detail = '') {
  if (cond) pass += 1;
  else fails.push(name + (detail ? '（' + detail + '）' : ''));
}

const registry = createToolRegistry();
const names = (platform) => registry.specs(platform).map((s) => s.name);
const all = names(undefined);
const allSet = new Set(all);
const setOf = (platform) => [...new Set(names(platform))].sort().join(',');

// ---------- 1. 必备：每个 Agent 都拿到全套工具，一个不少 ----------
for (const platform of AGENT_PLATFORMS) {
  const missing = all.filter((n) => !names(platform).includes(n));
  const extra = names(platform).filter((n) => !allSet.has(n));
  ok(missing.length === 0 && extra.length === 0, platform + ' 拿到与全集完全一致的工具集（必备底座）',
    '缺=' + missing.slice(0, 5).join(',') + ' 多=' + extra.slice(0, 5).join(','));
}

// 逐个点名：这些能力在教学/办公/竞赛/学习里都必须具备，不能被"按任务"砍掉
for (const platform of AGENT_PLATFORMS) {
  const have = new Set(names(platform));
  const required = ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash', 'WebSearch', 'WebFetch', 'TodoWrite', 'Agent', 'CronCreate', 'CronList', 'TaskCreate', 'TaskOutput'];
  const lack = required.filter((n) => !have.has(n));
  ok(lack.length === 0, platform + ' 具备读写/检索/脚本/定时/子任务全套后台能力', '缺=' + lack.join(','));
  ok(have.has('doc.write') && have.has('kb.search'), platform + ' 仍拿到既有业务工具（doc.write / kb.search）');
}

// ---------- 2. 差别只在顺序：各 Agent 的默认推荐不同 ----------
const focusOf = (platform) => focusToolsOf(platform);
for (const platform of AGENT_PLATFORMS) {
  const focus = focusOf(platform);
  const head = names(platform).slice(0, focus.length);
  const allInFocus = focus.every((n) => allSet.has(n));
  ok(allInFocus, platform + ' 的推荐清单里的工具全部真实存在', focus.filter((n) => !allSet.has(n)).join(','));
  ok(head.every((n) => focus.includes(n)), platform + ' 的工具顺序把推荐项排在前面', head.join(','));
  ok(JSON.stringify(focus) === JSON.stringify(profileOf(platform).focus), platform + ' 推荐清单与分工表一致');
}

ok(JSON.stringify(names('teaching')) !== JSON.stringify(names('office')), '教学与办公的顺序不同（差异体现在推荐，不体现在有无）');
ok(JSON.stringify(names('competition')) !== JSON.stringify(names('study')), '竞赛与学习的顺序不同');
ok(new Set(AGENT_PLATFORMS.map(setOf)).size === 1, '四个 Agent 的工具集合完全相同（后台能力必备）');

// ---------- 3. 不传平台：原顺序 + 全集（历史调用兼容） ----------
ok(names(undefined).length === all.length, '不传平台返回全集');
ok(names(undefined).join(',') !== names('office').join(','), '不传平台时不做推荐排序');

// ---------- 4. Runtime 层：目录条数一致、说明点明"必备" ----------
const { createRuntime } = await import('../agent-runtime/src/index.ts');
const { mkdtempSync, rmSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
const wsRoot = mkdtempSync(join(tmpdir(), 'profiles-'));
const rt = createRuntime({ workspaceRoot: wsRoot, providers: [] });
const totalOf = (p) => rt.catalogGroups(p ?? undefined).reduce((sum, g) => sum + g.items.length, 0);
const totals = AGENT_PLATFORMS.map((p) => totalOf(p));
ok(new Set(totals).size === 1 && totals[0] === totalOf(undefined), '四个 Agent 的能力目录条数与全集一致',
  AGENT_PLATFORMS.map((p, i) => p + '=' + totals[i]).join(' '));
const officeItems = rt.catalogGroups('office').flatMap((g) => g.items.map((i) => i.name));
ok(officeItems.includes('Bash') && officeItems.includes('WebSearch'), '办公目录里脚本与检索都在');
const teachingItems = rt.catalogGroups('teaching').flatMap((g) => g.items.map((i) => i.name));
ok(teachingItems.includes('Bash') && teachingItems.includes('CronCreate'), '教学目录里脚本与定时都在（不再被当成可选项）');
rmSync(wsRoot, { recursive: true, force: true });

// ---------- 5. 导航不新增入口 ----------
const nav = readFileSync(new URL('../apps/teacher-web/src/app/navigation.ts', import.meta.url), 'utf8');
// 只数导航项的 label：文件头注释里也会出现「对话」，按裸子串数会把注释算成入口
ok((nav.match(/label: '[^']*对话'/g) ?? []).length === 3, '导航里仍是三个 Agent 对话入口');
ok(!/protocol|claude|子智能体|定时任务|能力中心/i.test(nav), '导航里没有为新能力另开入口');
ok(!/to: '\/tools'|to: '\/agents'|to: '\/protocol'/.test(nav), '导航没有新增 /tools /agents /protocol 页面');
ok(MANDATORY_NOTE.includes('必备'), '分工表里写死了"必备底座"这句话');

if (fails.length) {
  console.error('✗ 失败 ' + fails.length + ' 项 / 通过 ' + pass + ' 项');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.warn('✓ Agent 能力自测通过（' + pass + '/' + pass + '）');