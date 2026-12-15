/**
 * 电脑控制真实桌面通道自测（只读通道）。
 *
 * 验证三件事：
 *  1) 真能读到本机窗口（不是演示数据）；
 *  2) 真能截到屏，且落盘的是合法 PNG（校验文件头，不靠文件名）；
 *  3) 纯观察清单可以真执行；含点击/键入的清单仍然拒绝执行并留痕（不越权）。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computerTools } from '../agent-runtime/src/tools/computer/tools.ts';
import { captureScreen, probeDesktop, screenPath } from '../agent-runtime/src/tools/computer/desktop.ts';

let pass = 0;
let fail = 0;
function ok(name, cond, extra = '') {
  if (cond) {
    pass += 1;
    console.log('  ✓ ' + name);
  } else {
    fail += 1;
    console.log('  ✗ ' + name + (extra ? '  → ' + extra : ''));
  }
}

const tool = (name) => {
  const found = computerTools.find((t) => t.name === name);
  if (!found) throw new Error('缺少工具：' + name);
  return found;
};

const root = mkdtempSync(join(tmpdir(), 'desktop-test-'));
const ctx = { workspace: { root }, taskId: 'task-desktop-test', user: { id: 'u-teacher-001' } };

console.log('\n[1] 通道探测');
const probe = probeDesktop();
ok('Windows 上通道可用', process.platform !== 'win32' || probe.available === true, JSON.stringify({ channel: probe.channel, error: probe.error }));
ok('通道标识为 desktop_windows', probe.channel === 'desktop_windows' || probe.channel === 'unsupported_platform', probe.channel);
ok('窗口字段结构正确', Array.isArray(probe.windows) && probe.windows.every((w) => typeof w.pid === 'number' && typeof w.title === 'string'));
ok('采样时间可解析', !Number.isNaN(Date.parse(probe.sampledAt)));

console.log('\n[2] computer.observe');
const observe = await tool('computer.observe').handler({}, ctx);
ok('观察成功并返回真实窗口数', observe.ok === true && Array.isArray(observe.data.windows), JSON.stringify(observe.data).slice(0, 200));
ok('摘要里带窗口数与前台标题', /读取真实桌面：\d+ 个窗口/.test(observe.digest) && observe.digest.includes('前台'), observe.digest);
ok('窗口数与探测一致', observe.data.windows.length === probe.windows.length, observe.data.windows.length + ' vs ' + probe.windows.length);

const withShot = await tool('computer.observe').handler({ capture: true }, ctx);
const shotPath = withShot.data?.screen?.path;
ok('带截图观察返回截图路径', withShot.ok === true && Boolean(shotPath) && existsSync(shotPath), String(shotPath));
if (shotPath) {
  const head = readFileSync(shotPath).subarray(0, 8);
  ok('截图是合法 PNG（文件头校验）', head.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), head.toString('hex'));
}

console.log('\n[3] computer.screen');
const screen = await tool('computer.screen').handler({}, ctx);
ok('截图工具成功', screen.ok === true && screen.data.bytes > 1000, JSON.stringify(screen.data));
ok('截图落在工作区 .cockpit 下', String(screen.data.path).includes('.cockpit'));

console.log('\n[4] 执行边界');
const dir = join(root, '.cockpit');
mkdirSync(dir, { recursive: true });

const observeOnly = {
  goal: '看一眼当前桌面',
  mode: 'demo',
  channel: 'not_connected',
  note: '测试用',
  approvals: 0,
  steps: [
    { id: 's1', title: '观察当前屏幕', action: { kind: 'observe', target: 'screen', summary: '读取前台窗口标题' }, level: 'L0', reason: '只读', expected: '拿到标题', needsApproval: false },
  ],
};
writeFileSync(join(dir, 'plan-observe.json'), JSON.stringify(observeOnly), 'utf8');
const ranObserve = await tool('computer.execute').handler({ planFile: 'plan-observe.json' }, ctx);
ok('纯观察清单可以真执行', ranObserve.ok === true && ranObserve.digest.includes('已执行纯观察清单'), ranObserve.digest);

const withInput = {
  ...observeOnly,
  steps: [
    ...observeOnly.steps,
    { id: 's2', title: '在表单里键入', action: { kind: 'input', target: 'browser', summary: '在表单逐字段键入' }, level: 'L2', reason: '本机输入', expected: '字段填好', needsApproval: false },
  ],
};
writeFileSync(join(dir, 'plan-input.json'), JSON.stringify(withInput), 'utf8');
const refused = await tool('computer.execute').handler({ planFile: 'plan-input.json' }, ctx);
ok('含键入的清单被拒绝执行', refused.ok === false && refused.error === 'input_requires_authorization', JSON.stringify({ error: refused.error, digest: refused.digest }));
ok('拒绝文案说明键鼠需授权', refused.digest.includes('本地代理'), refused.digest);

const forbidden = {
  ...observeOnly,
  steps: [
    ...observeOnly.steps,
    { id: 's2', title: '关机', action: { kind: 'app', target: 'explorer', summary: 'shutdown /s' }, level: 'L4', reason: '黑名单', expected: '无', needsApproval: false },
  ],
};
writeFileSync(join(dir, 'plan-fatal.json'), JSON.stringify(forbidden), 'utf8');
const blocked = await tool('computer.execute').handler({ planFile: 'plan-fatal.json' }, ctx);
ok('命中黑名单直接拒绝', blocked.ok === false && blocked.error === 'blocked_action', JSON.stringify({ error: blocked.error }));

console.log('\n[5] 留痕');
const auditFile = join(root, '.audit', 'computer.jsonl');
ok('审计文件已生成', existsSync(auditFile));
if (existsSync(auditFile)) {
  const lines = readFileSync(auditFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  ok('纯观察执行记为 ok', lines.some((l) => l.planFile === 'plan-observe.json' && l.outcome === 'ok'));
  ok('键入清单执行记为 denied', lines.some((l) => l.planFile === 'plan-input.json' && l.outcome === 'denied'));
  ok('留痕带操作者与时间', lines.every((l) => l.actor && l.at && !Number.isNaN(Date.parse(l.at))));
}

console.log('\n[6] 截图路径与越界');
const p = screenPath(root, 1);
ok('截图路径固定落在 .cockpit', p.endsWith('.png') && p.includes('.cockpit'));
ok('探测不到通道时给原因而不是抛异常', captureScreen(join(root, 'nope', 'x.png')).ok === false || process.platform === 'win32');

rmSync(root, { recursive: true, force: true });

console.log('\n结果：' + pass + ' 项通过，' + fail + ' 项失败');
process.exit(fail === 0 ? 0 : 1);