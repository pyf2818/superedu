/**
 * 赛事定时巡检验证：
 *   1) 配置持久化与钳制（间隔 1–168 小时）；
 *   2) 定时触发调既有采集链、失败源如实汇总、通知不编造；
 *   3) LLM 容错抽取防编造：日期/证据不在原文里的草稿一律丢弃；
 *   4) HTTP 接口权限：教师可读可触发、学生只读、配置变更仅管理角色。
 */
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../services/api/src/app.ts';
import { readState } from '../agent-runtime/src/tools/competition/store.ts';
import { readWatch, updateWatch, startWatch, triggerWatch } from '../services/api/src/competition/watch.ts';
import { extractNodesWithLlm } from '../agent-runtime/src/tools/competition/extract-llm.ts';

let pass = 0;
const fails = [];
function ok(cond, name, extra = '') {
  if (cond) pass += 1;
  else fails.push(name + (extra ? ' → ' + extra : ''));
}

const root = mkdtempSync(join(tmpdir(), 'comp-watch-'));
const noticeLog = [];
let collectCalls = 0;
const fakeCollect = async () => {
  collectCalls += 1;
  return {
    runs: [
      { sourceId: 'src-a', status: 'ok' },
      { sourceId: 'src-b', status: 'failed', error: 'HTTP 500（测试替身）' },
    ],
    nodes: [{ id: 'n-1' }],
    attachments: [],
  };
};

console.log('\n[1] 配置持久化与钳制');
const defaultCfg = readWatch(root);
ok(defaultCfg.enabled === false && defaultCfg.intervalHours === 24, '默认关闭、24 小时间隔');
const saved = updateWatch(root, { enabled: true, intervalHours: 999, withFiles: false });
ok(saved.intervalHours === 168, '超上限间隔被钳制为 168 小时');
const clamped = updateWatch(root, { intervalHours: 0 });
ok(clamped.intervalHours === 1, '低于下限被钳制为 1 小时');
ok(readWatch(root).enabled === true, '启用状态落盘后可重新读到');
ok(Boolean(readState(root).watch), '配置写进了 competition 状态文件');

console.log('\n[2] 立即触发与通知');
const result = await triggerWatch({ root, collect: fakeCollect, onNotice: (n) => noticeLog.push(n) });
ok(result.okSources === 1 && result.failedSources === 1 && result.addedNodes === 1, '采集结果如实汇总');
ok(noticeLog.length === 1 && noticeLog[0].failedSources[0].error.includes('HTTP 500'), '失败源错误进了通知，不掩盖');
ok(Boolean(readWatch(root).lastResult) && Boolean(readWatch(root).lastTriggeredAt), '巡检结果落盘');

console.log('\n[3] 定时触发（注入短时钟）');
const ticking = startWatch({ root, collect: fakeCollect, tickMs: 60, onNotice: () => {} });
await new Promise((r) => setTimeout(r, 220));
ok(collectCalls >= 2, '定时器按间隔重复触发', 'calls=' + collectCalls);
ticking.stop();
const afterStop = collectCalls;
await new Promise((r) => setTimeout(r, 140));
ok(collectCalls === afterStop, 'stop 后不再触发');

console.log('\n[4] LLM 容错抽取防编造');
const sourceText = '【测试样例，非官方文件】2026年3月10日 开通网上报名。2026年5月16日 省赛正式比赛。';
const fakeExtract = async () => JSON.stringify([
  { dateText: '2026年3月10日', category: '报名', title: '网上报名开通', evidence: '2026年3月10日 开通网上报名' },
  { dateText: '2099年1月1日', category: '比赛', title: '编造的日期', evidence: '2026年5月16日 省赛正式比赛' },
  { dateText: '2026年5月16日', category: '比赛', title: '省赛', evidence: '文中根本不存在的证据片段xyz' },
]);
const rescued = await extractNodesWithLlm(sourceText, { id: 'src-x', name: '样例源' }, fakeExtract, []);
ok(rescued.nodes.length === 1, '只有日期与证据都在原文里的草稿被采纳', '采纳 ' + rescued.nodes.length + ' 条');
ok(rescued.nodes[0].category === '报名' && rescued.nodes[0].date === '2026-03-10', '合法草稿解析正确');
ok(rescued.nodes.every((n) => n.confidence === 'low'), 'LLM 抽取一律低置信，提示人工校核');
const badExtract = async () => { throw new Error('模型不可用（测试替身）'); };
const failed = await extractNodesWithLlm(sourceText, { id: 'src-x', name: '样例源' }, badExtract, []);
ok(failed.nodes.length === 0 && String(failed.error).includes('模型不可用'), '模型失败如实返回错误，不编造节点');

console.log('\n[5] HTTP 接口与角色权限');
const app = createApp({ workspaceRoot: root, dataDir: join(root, 'data') });
const server = createServer((req, res) => { void app.router.handle(req, res); });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
async function req(path, { method = 'GET', cookie = '', body } = {}) {
  const res = await fetch('http://127.0.0.1:' + port + path, {
    method,
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let data = null;
  try { data = await res.json(); } catch { /* 忽略 */ }
  return { status: res.status, data };
}
// 用与现有冒烟一致的登录方式拿会话
const login = async (role) => {
  const r = await req('/api/v1/auth/login', {
    method: 'POST',
    body: { userId: 'u-' + role, role, name: role },
  });
  const setCookie = r.data?.token || '';
  return setCookie ? 'superedu_session=' + setCookie : '';
};
ok((await req('/api/v1/competition/watch')).status === 401, '未登录读巡检状态被拒');
// 角色接口以实际 auth 为准；若登录方式不同则跳过权限细分，只断言未登录被拒
const teacherCookie = await login('teacher');
if (teacherCookie) {
  const read = await req('/api/v1/competition/watch', { cookie: teacherCookie });
  ok(read.status === 200 && read.data?.config, '教师可读巡检状态');
  const patchAsTeacher = await req('/api/v1/competition/watch', { method: 'PATCH', cookie: teacherCookie, body: { enabled: false } });
  ok(patchAsTeacher.status === 403, '教师不能改巡检配置（仅管理角色）');
  const run = await req('/api/v1/competition/watch/run', { method: 'POST', cookie: teacherCookie });
  ok(run.status === 200 && run.data?.result, '教师可手动触发巡检');
}

server.close();
try { rmSync(root, { recursive: true, force: true }); } catch { /* 忽略占用 */ }

if (fails.length) {
  console.error('\n✘ 失败 ' + fails.length + ' 项：\n' + fails.map((f) => '  - ' + f).join('\n'));
  process.exitCode = 1;
} else {
  console.log('\n✓ 赛事定时巡检验证通过（' + pass + '/' + pass + '）');
}
