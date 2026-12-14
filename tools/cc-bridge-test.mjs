/**
 * 桥接与调度自测：Agent → Runtime、Cron → 真实调度器。
 * 运行：node tools/cc-bridge-test.mjs
 */
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runProtocolTool, createProtocolContext } from '../agent-runtime/src/protocol/index.ts';
import { createRuntimeSubagentRunner, createRuntimeCronRunner, createProtocolWiring } from '../agent-runtime/src/protocol/bridges.ts';
import { createCronScheduler } from '../agent-runtime/src/protocol/scheduler.ts';

let pass = 0;
const fails = [];
function ok(cond, name) {
  if (cond) pass += 1;
  else fails.push(name);
}
const noSleep = async () => {};

/** 假 Runtime：get 按 sequence 逐次推进状态，用于验证「等待终态」的真实行为 */
function makeRuntime(sequence, summary, artifacts) {
  const submitted = [];
  const calls = new Map();
  return {
    submitted,
    submit(input) {
      const id = 'task-' + (submitted.length + 1);
      submitted.push(input);
      calls.set(id, 0);
      return { taskId: id };
    },
    get(id) {
      if (!calls.has(id)) return undefined;
      const n = calls.get(id);
      calls.set(id, n + 1);
      const status = sequence[Math.min(n, sequence.length - 1)];
      return { status, summary, artifacts };
    },
  };
}

const req = { description: '写教案', prompt: '写一份教案' };
const baseInput = () => ({ platform: 'teaching', intent: 'teaching', sandbox: 'workspace-write', user: { id: 'u1', name: '张老师', role: 'teacher' }, kbBaseIds: [] });

// ---------- Agent → Runtime ----------
const okRuntime = makeRuntime(['running', 'running', 'completed'], '教案已完成', [{ title: '教案.docx' }]);
const runner = createRuntimeSubagentRunner({ runtime: okRuntime, input: baseInput, pollMs: 1, timeoutMs: 1000, sleep: noSleep });
const delegated = await runner(req);
ok(delegated.status === 'completed', '子智能体拿到 completed');
ok(String(delegated.result).includes('教案已完成'), '子智能体带回 summary');
ok(String(delegated.result).includes('教案.docx'), '子智能体带回产物名');
ok(okRuntime.submitted[0].prompt === '写一份教案', '提交内容用子任务 prompt');
ok(okRuntime.submitted[0].platform === 'teaching', '上下文由调用方提供');

const bgRuntime = makeRuntime(['running'], '未完成');
const bgDelegated = await createRuntimeSubagentRunner({ runtime: bgRuntime, input: baseInput, background: true, sleep: noSleep })(req);
ok(bgDelegated.status === 'async_launched' && bgDelegated.agentId === 'task-1', 'background 立即返回 async_launched');

const stuckRuntime = makeRuntime(['running'], '还没好');
const timedOut = await createRuntimeSubagentRunner({ runtime: stuckRuntime, input: baseInput, pollMs: 1, timeoutMs: 15, sleep: noSleep })(req);
ok(timedOut.status === 'failed' && String(timedOut.result).includes('running'), '超时如实报 failed 且带真实状态');

const failedRuntime = makeRuntime(['failed'], '模型报错');
const failed = await createRuntimeSubagentRunner({ runtime: failedRuntime, input: baseInput, pollMs: 1, timeoutMs: 1000, sleep: noSleep })(req);
ok(failed.status === 'failed' && String(failed.result).includes('模型报错'), '失败原因透传');

// ---------- Agent 工具走桥接 ----------
const root = mkdtempSync(join(tmpdir(), 'ccbridge-'));
const runtime = makeRuntime(['completed'], '工具内委派成功', []);
const ctx = createProtocolContext({ workspaceRoot: root, deps: { runSubagent: createRuntimeSubagentRunner({ runtime, input: baseInput, pollMs: 1, timeoutMs: 1000, sleep: noSleep }) } });
const agentOut = await runProtocolTool('Agent', req, ctx);
ok(agentOut.data.status === 'completed' && String(agentOut.data.result).includes('工具内委派成功'), 'Agent 工具直连 Runtime');

// ---------- Cron → Runtime ----------
const cronRuntime = makeRuntime(['completed'], '巡检完成', []);
const cronRun = createRuntimeCronRunner({ runtime: cronRuntime, input: () => baseInput(), pollMs: 1, timeoutMs: 1000, sleep: noSleep });
const cronResult = await cronRun('巡检一次', { id: 'cron-0001' });
ok(cronResult.ok === true && cronResult.detail.includes('巡检完成'), 'Cron 执行器把 prompt 跑成真实任务');

// ---------- 调度器 ----------
let clock = Date.now();
const schedCtx = createProtocolContext({ workspaceRoot: root, deps: { now: () => clock } });
const created = await runProtocolTool('CronCreate', { cron: '*/5 * * * *', prompt: '巡检', durable: true }, schedCtx);
const cronId = created.data.id;
const entry = schedCtx.state.cron.get(cronId);
entry.nextRunAt = clock - 1000;

const calls = [];
const scheduler = createCronScheduler({
  ctx: schedCtx,
  run: async (prompt) => {
    calls.push(prompt);
    return { ok: true, detail: '跑完了' };
  },
  intervalMs: 5,
});
const records = await scheduler.tick();
ok(records.length === 1 && calls[0] === '巡检', '到期任务被执行一次');
ok(records[0].ok === true && records[0].cronId === cronId, '执行记录可追溯');
ok(entry.nextRunAt > clock, '重复任务重算下次触发');
ok(entry.lastStatus === 'ok' && entry.runs === 1, '条目回写上次结果与次数');
const durableFile = join(root, '.agent', 'scheduled_tasks.json');
ok(existsSync(durableFile) && JSON.parse(readFileSync(durableFile, 'utf8'))[0].nextRunAt === entry.nextRunAt, 'durable 任务落盘同步');
ok(schedCtx.state.cronRuns.length === 1, '运行历史进入会话状态');
const listed = await runProtocolTool('CronList', {}, schedCtx);
ok(listed.data.tasks[0].lastStatus === 'ok', 'CronList 能回看上次结果');

// 一次性任务：跑完即删（内存与落盘都要删）
const once = await runProtocolTool('CronCreate', { cron: '*/5 * * * *', prompt: '只跑一次', recurring: false, durable: true }, schedCtx);
schedCtx.state.cron.get(once.data.id).nextRunAt = clock - 1000;
const onceRecords = await scheduler.tick();
ok(onceRecords.length === 1 && onceRecords[0].cronId === once.data.id, '一次性任务被执行');
ok(!schedCtx.state.cron.has(once.data.id), '一次性任务跑完从内存移除');
ok(!JSON.parse(readFileSync(durableFile, 'utf8')).some((e) => e.id === once.data.id), '一次性任务跑完从落盘移除');

// 失败也要记账，且不丢任务（用会抛错的执行器）
const failing = await runProtocolTool('CronCreate', { cron: '*/5 * * * *', prompt: '会失败', durable: false }, schedCtx);
const failingEntry = schedCtx.state.cron.get(failing.data.id);
failingEntry.nextRunAt = clock - 1000;
const failingScheduler = createCronScheduler({
  ctx: schedCtx,
  run: async () => {
    throw new Error('模型不可用');
  },
  intervalMs: 5,
});
const failRecords = await failingScheduler.tick();
ok(failRecords.length === 1 && failRecords[0].ok === false, '失败记录为 ok=false');
ok(failRecords[0].detail.includes('模型不可用'), '失败原因写进执行记录');
ok(failingEntry.lastStatus === 'failed' && schedCtx.state.cron.has(failing.data.id), '失败任务保留并标记');

// start/stop：interval 真起来，停止后不再触发
const live = await runProtocolTool('CronCreate', { cron: '*/5 * * * *', prompt: '定时巡检' }, schedCtx);
schedCtx.state.cron.get(live.data.id).nextRunAt = clock - 1000;
let ticked = 0;
const liveScheduler = createCronScheduler({ ctx: schedCtx, run: async () => { ticked += 1; return { ok: true, detail: 'ok' }; }, intervalMs: 5 });
liveScheduler.start();
ok(liveScheduler.isRunning() === true, 'start 后处于运行态');
await new Promise((resolve) => { setTimeout(resolve, 40); });
liveScheduler.stop();
const afterStop = ticked;
await new Promise((resolve) => { setTimeout(resolve, 30); });
ok(afterStop >= 1, '定时器到点真实执行');
ok(ticked === afterStop && liveScheduler.isRunning() === false, 'stop 后不再触发');

// 一行装配：deps + scheduler 一起给，调用方只管 start/stop
const wiringCtx = createProtocolContext({ workspaceRoot: join(root, 'wiring'), deps: { now: () => clock } });
const wiringRuntime = makeRuntime(['completed'], '接线完成', []);
const wiring = createProtocolWiring(wiringCtx, {
  runtime: wiringRuntime,
  subagentInput: () => ({ platform: 'teaching', intent: 'teaching', sandbox: 'read-only', kbBaseIds: [] }),
  cronInput: () => ({ platform: 'teaching', intent: 'teaching', sandbox: 'read-only', kbBaseIds: [] }),
  sleep: async () => {},
  pollMs: 1,
});
wiringCtx.deps.runSubagent = wiring.deps.runSubagent;
const wiredAgent = await runProtocolTool('Agent', { description: '装配', prompt: '跑一下' }, wiringCtx);
ok(wiredAgent.data.status === 'completed' && wiredAgent.data.result.includes('接线完成'), '装配后的 Agent 直接可用');
const wiredCron = await runProtocolTool('CronCreate', { cron: '*/5 * * * *', prompt: '装配巡检' }, wiringCtx);
wiringCtx.state.cron.get(wiredCron.data.id).nextRunAt = clock - 1000;
const wiredRecords = await wiring.scheduler.tick();
ok(wiredRecords.length === 1 && wiredRecords[0].ok === true, '装配后的调度器真跑了一次');
ok(wiring.scheduler.isRunning() === false, '未 start 时调度器不空转');

rmSync(root, { recursive: true, force: true });

if (fails.length) {
  console.error('✗ 失败 ' + fails.length + ' 项 / 通过 ' + pass + ' 项');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.warn('✓ 桥接与调度自测通过（' + pass + '/' + (pass + fails.length) + '）');