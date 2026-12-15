/**
 * 计划级整份授权自测：不依赖真实桌面，用 mock 本机代理验证「一次批准、逐步核验、失败熔断」。
 */
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { createPlanGrant, gatePlanStep, settlePlanStep, stepFingerprint, PLAN_MAX_STEPS } from '../agent-runtime/src/tools/computer/plan-grant.ts';
import { authorizePlan, findPlan, runPlanStep, cancelPlan } from '../services/api/src/channels/computer-plan.ts';

let pass = 0;
let fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass += 1; console.log('  ✓ ' + name); }
  else { fail += 1; console.log('  ✗ ' + name + (extra ? '  → ' + extra : '')); }
}

const root = mkdtempSync(join(tmpdir(), 'plan-grant-test-'));
const steps = [
  { title: '移动鼠标', action: { kind: 'move', x: 100, y: 200 }, expectTitle: '报名系统' },
  { title: '点击提交', action: { kind: 'click', x: 100, y: 240 }, expectTitle: '报名系统', expectHwnd: 12345 },
  { title: '键入姓名', action: { kind: 'type', text: '张三' }, expectTitle: '报名系统' },
];

console.log('\n[1] 授权生成与边界');
const made = createPlanGrant({ actor: 'u1', goal: '填报报名表', steps });
ok('生成成功且步数正确', made.ok && made.grant.steps.length === 3, JSON.stringify(made).slice(0, 200));
const g = made.grant;
ok('整份指纹是 64 位 sha256', /^[0-9a-f]{64}$/.test(g.fingerprint), g.fingerprint);
ok('默认 60 秒有效期', g.expiresAt - g.createdAt === 60000, String(g.expiresAt - g.createdAt));
ok('步骤各带指纹', g.steps.every((s) => /^[0-9a-f]{64}$/.test(s.fingerprint)));
ok('缺目标被拒', createPlanGrant({ actor: 'u1', goal: '', steps }).ok === false);
ok('空步骤被拒', createPlanGrant({ actor: 'u1', goal: '填报', steps: [] }).ok === false);
ok('超过 20 步被拒', createPlanGrant({ actor: 'u1', goal: '填报', steps: Array.from({ length: PLAN_MAX_STEPS + 1 }, () => steps[0]) }).ok === false);
ok('非法动作被拒', createPlanGrant({ actor: 'u1', goal: '填报', steps: [{ action: { kind: 'key', key: 'win' } }] }).ok === false);
ok('非法句柄被拒', createPlanGrant({ actor: 'u1', goal: '填报', steps: [{ action: { kind: 'move', x: 1, y: 1 }, expectHwnd: -1 }] }).ok === false);
const tampered = { ...g.steps[0], action: { kind: 'move', x: 999, y: 999 } };
ok('改步骤后单步指纹变化', stepFingerprint(tampered) !== g.steps[0].fingerprint);
const regen = createPlanGrant({ actor: 'u1', goal: '填报', steps });
ok('不同授权实例指纹不同（防重放）', regen.ok && regen.grant.fingerprint !== g.fingerprint);

console.log('\n[2] 执行门禁');
ok('首步可放行', gatePlanStep(g, { fingerprint: g.fingerprint, stepId: 's1', now: g.createdAt }).ok === true);
ok('指纹不符被拒', gatePlanStep(g, { fingerprint: 'bad', stepId: 's1', now: g.createdAt }).ok === false);
ok('乱序被拒', gatePlanStep(g, { fingerprint: g.fingerprint, stepId: 's2', now: g.createdAt }).code === 'out_of_order');
ok('过期被拒', gatePlanStep(g, { fingerprint: g.fingerprint, stepId: 's1', now: g.expiresAt }).code === 'expired');
settlePlanStep(g, 's1', true, '');
ok('成功后游标推进', g.cursor === 1 && g.status === 'running' && g.usedStepIds.includes('s1'));
ok('重放被拒', gatePlanStep(g, { fingerprint: g.fingerprint, stepId: 's1', now: g.createdAt }).code === 'already_used');
ok('第二步可放行', gatePlanStep(g, { fingerprint: g.fingerprint, stepId: 's2', now: g.createdAt }).ok === true);
settlePlanStep(g, 's2', true, '');
settlePlanStep(g, 's3', true, '');
ok('全部完成转 done', g.status === 'done' && g.cursor === 3);
const failed = createPlanGrant({ actor: 'u1', goal: '填报', steps }).grant;
settlePlanStep(failed, 's1', false, '前台窗口不符');
ok('任一步失败整份熔断', failed.status === 'failed' && gatePlanStep(failed, { fingerprint: failed.fingerprint, stepId: 's2' }).code === 'plan_failed');

console.log('\n[3] 服务端编排 + mock 本机代理');
const calls = [];
let failNext = false;
const server = createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, input: true, stopped: false, foreground: '报名系统', allowKinds: ['click'] })); return; }
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    calls.push(JSON.parse(body || '{}'));
    res.writeHead(failNext ? 409 : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(failNext ? { ok: false, error: 'foreground_mismatch', message: '前台窗口不符' } : { ok: true, detail: 'mock ok' }));
  });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const env = { SUPEREDU_LOCAL_AGENT_URL: 'http://127.0.0.1:' + port, SUPEREDU_LOCAL_AGENT_TOKEN: 'test-token' };

const authorized = authorizePlan(root, { actor: 'u-teacher', goal: '填报报名表', steps });
ok('服务端授权落盘', authorized.ok && findPlan(root, authorized.grant.id)?.fingerprint === authorized.grant.fingerprint);
ok('授权文件存在', existsSync(join(root, '.channel', 'computer', 'plans.json')));
const gid = authorized.grant.id;
const fp = authorized.grant.fingerprint;

const r1 = await runPlanStep(root, gid, { fingerprint: fp, stepId: 's1', env });
ok('第一步执行成功', r1.ok === true && r1.grant.status === 'running', JSON.stringify({ ok: r1.ok, code: r1.code }));
ok('下发带一次性 nonce 与预期窗口', calls[0].nonce && calls[0].expectTitle === '报名系统' && calls[0].action.kind === 'move');
const r2 = await runPlanStep(root, gid, { fingerprint: fp, stepId: 's2', env });
ok('第二步下发带 HWND 锁', calls[1].expectHwnd === 12345 && r2.ok === true);
const r3 = await runPlanStep(root, gid, { fingerprint: fp, stepId: 's3', env });
ok('第三步完成整份计划', r3.ok && r3.grant.status === 'done' && /全部执行完成/.test(r3.message));
ok('三步指纹各自不同', calls.every((c, i) => c.nonce !== calls[(i + 1) % 3].nonce));
ok('完成后再执行被拒', (await runPlanStep(root, gid, { fingerprint: fp, stepId: 's1', env })).code === 'plan_done');

const second = authorizePlan(root, { actor: 'u-teacher', goal: '第二次填报', steps });
failNext = true;
const bad = await runPlanStep(root, second.grant.id, { fingerprint: second.grant.fingerprint, stepId: 's1', env });
ok('代理失败时整份熔断', bad.ok === false && bad.grant.status === 'failed' && /熔断/.test(bad.message));
ok('熔断后后续步骤被拒', (await runPlanStep(root, second.grant.id, { fingerprint: second.grant.fingerprint, stepId: 's2', env })).code === 'plan_failed');

const third = authorizePlan(root, { actor: 'u-teacher', goal: '取消测试', steps });
const cancelled = cancelPlan(root, third.grant.id);
ok('取消后状态为 cancelled', cancelled?.grant.status === 'cancelled');
ok('取消后执行被拒', (await runPlanStep(root, third.grant.id, { fingerprint: third.grant.fingerprint, stepId: 's1', env })).code === 'cancelled');
const saved = JSON.parse(readFileSync(join(root, '.channel', 'computer', 'plans.json'), 'utf8'));
ok('审计留痕含全部计划', saved.plans.length === 3);

await new Promise((resolve) => server.close(resolve));
rmSync(root, { recursive: true, force: true });
console.log('\n结果：' + pass + ' 项通过，' + fail + ' 项失败');
process.exit(fail === 0 ? 0 : 1);
