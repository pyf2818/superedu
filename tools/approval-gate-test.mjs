/**
 * 审批门禁回归自测：跨任务劫持、等待超时、会话级放行的参数粒度。
 * 修的三个缺陷：decide 只认审批号不认任务、ask 挂起无超时、会话放行按工具名记账。
 */
import { createApprovalGate } from '../agent-runtime/src/policy/approval.ts';
import { argsFingerprint } from '../agent-runtime/src/policy/approval.ts';

let pass = 0;
const fail = [];
function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log('  ✓ ' + name + (detail ? '  — ' + detail : ''));
  } else {
    fail.push(name);
    console.log('  ✗ ' + name + (detail ? '  — ' + detail : ''));
  }
}

console.log('\n[1] 审批号归属校验：别的任务的审批号批不动');
let asked = null;
const gate = createApprovalGate((req) => { asked = req; });
let pending = null;
gate.ask({ taskId: 'task-a', level: 'L3', action: 'Bash', preview: 'rm -rf build' }).then((answer) => { pending = answer; });
check('审批号是随机串，非自增', /^ap-[0-9a-f]{32}$/.test(asked.approvalId), asked.approvalId);
const hijack = gate.decide('task-b', asked.approvalId, 'approve');
check('跨任务批不动，返回 false', hijack === false);
check('原主人批依然有效', gate.decide('task-a', asked.approvalId, 'approve') === true);
await Promise.resolve();
await new Promise((resolve) => setTimeout(resolve, 0));
check('原任务拿到批准结果', pending !== null && pending.decision === 'approve', pending ? pending.decision : 'null');
check('不存在的审批号批不动', gate.decide('task-a', 'ap-' + '0'.repeat(32), 'approve') === false);
check('别人的任务看不到我的挂起单', gate.pendingOf('task-b') === undefined);

console.log('\n[2] 等待超时：没人批就按拒绝收尾，任务不挂死');
let expired = null;
const slowGate = createApprovalGate(
  () => {},
  (req) => { expired = req; },
  30, // 毫秒级超时，避免测试等五分钟
);
// 审批计时器 unref 过，测试里拿个 ref 的定时器吊住事件循环，等 30ms 兜底触发
const keepAlive = setInterval(() => {}, 1000);
const slowAnswer = await slowGate.ask({ taskId: 'task-d', level: 'L3', action: 'Bash', preview: 'sleep' });
clearInterval(keepAlive);
check('超时后按拒绝返回', slowAnswer.decision === 'reject', slowAnswer.decision);
check('超时回调触发，界面可摘卡', expired !== null && expired.taskId === 'task-d');
check('等待项已摘除：旧审批号再批无效', slowGate.decide('task-d', slowAnswer.approvalId, 'approve') === false);

console.log('\n[3] 会话级放行：批过的（工具名 + 参数指纹）才放行，换参数要重批');
const sessionGate = createApprovalGate(() => {});
sessionGate.rememberSession('task-e', 'Bash', argsFingerprint({ command: 'ls' }));
check('同参数命中放行', sessionGate.sessionApproved('task-e', 'Bash', argsFingerprint({ command: 'ls' })));
check('同工具换参数不命中', !sessionGate.sessionApproved('task-e', 'Bash', argsFingerprint({ command: 'rm -rf x' })));
check('别的任务不命中', !sessionGate.sessionApproved('task-f', 'Bash', argsFingerprint({ command: 'ls' })));
check('键序不同的等价参数视为同指纹', argsFingerprint({ a: 1, b: 2 }) === argsFingerprint({ b: 2, a: 1 }));

console.log('\n结果：通过 ' + pass + ' 项，失败 ' + fail.length + ' 项' + (fail.length ? '（' + fail.join('、') + '）' : ''));
process.exit(fail.length ? 1 : 0);
