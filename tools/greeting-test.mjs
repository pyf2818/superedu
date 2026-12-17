/** 问候短路识别自测：只认整句寒暄，带任务的句子必须照常走完整流程 */
import assert from 'node:assert/strict';
import { isDirectQuestion, isLightGreeting } from '../agent-runtime/src/core/greeting.ts';
import { teamWanted } from '../agent-runtime/src/core/subagents.ts';
import { runTask } from '../agent-runtime/src/core/loop.ts';
import { createEventBus } from '../agent-runtime/src/core/events.ts';

assert.equal(isLightGreeting('你好'), true);
assert.equal(isLightGreeting('你好！'), true);
assert.equal(isLightGreeting('  您好，  '), true);
assert.equal(isLightGreeting('Hello'), true);
assert.equal(isLightGreeting('谢谢'), true);
assert.equal(isLightGreeting('你好，帮我写一份教案'), false);
assert.equal(isLightGreeting(''), false);
assert.equal(isLightGreeting('帮我做一下这个题'), false);

// 问 Agent 本身（身份/能力）：同样单轮直答，不该被规划成套教案任务派给专家团
assert.equal(isLightGreeting('你是谁'), true);
assert.equal(isLightGreeting('你是谁？'), true);
assert.equal(isLightGreeting('你叫什么名字'), true);
assert.equal(isLightGreeting('你能做什么'), true);
assert.equal(isLightGreeting('介绍一下你自己'), true);
assert.equal(isLightGreeting('你有什么功能'), true);
assert.equal(isLightGreeting('你是谁，帮我写一份教案'), false);
assert.equal(isLightGreeting('你是谁的老师，这个班多少人'), false);

// 解释/疑问类：整句在问且不带行动动词，才走单轮直答
assert.equal(isDirectQuestion('什么是机器学习'), true);
assert.equal(isDirectQuestion('解释一下 BOPPPS 模型'), true);
assert.equal(isDirectQuestion('BOPPPS 有几部分？'), true);
assert.equal(isDirectQuestion('Python 和 JavaScript 有什么区别'), true);
assert.equal(isDirectQuestion('帮我写一份教案'), false);
assert.equal(isDirectQuestion('设计一节课的教学流程'), false);
assert.equal(isDirectQuestion('查一下知识库里有没有赛项规程'), false);
assert.equal(isDirectQuestion('你好'), false); // 问候归 isLightGreeting，不走这里

// 团队分派：开关开了也要看复杂度，单步任务不拆团队；没表态一律不派（不自动组专家团）
assert.equal(teamWanted(true, 1), false);
assert.equal(teamWanted(true, 2), true);
assert.equal(teamWanted(true, 4), true);
assert.equal(teamWanted(false, 8), false);
assert.equal(teamWanted(undefined, 4), false);
assert.equal(teamWanted(undefined, 3), false);

// 端到端：问候走单轮直答——1 步计划、模型请求不带工具、不进入多轮执行
const events = createEventBus();
const requests = [];
const provider = {
  id: 'stub', label: 'stub', kind: 'local', capabilities: ['fast.chat', 'reasoning.long'], available: () => true,
  async *stream(req) {
    requests.push(req);
    yield { type: 'delta', text: '你好！' };
    yield { type: 'done', reason: 'stop' };
  },
};
let status = '';
const outcome = await runTask({
  taskId: 'greet-1',
  input: { platform: 'study', intent: 'greet', prompt: '你好', kbBaseIds: [], sandbox: 'workspace-write', user: { id: 'u1', name: '学生', role: 'student' } },
  events,
  checkpoints: { load: () => undefined, save: () => {} },
  tools: {},
  gate: { ask: async () => { throw new Error('问候不应触发审批'); } },
  router: { pick: () => provider },
  sandbox: { paths: {}, mode: 'workspace-write', resolveWrite: (p) => p, resolveRead: (p) => p },
  memory: '',
  isCancelled: () => false,
  onStatus: (next) => { status = next; },
}, new Map());
const frames = events.log('greet-1').map((frame) => frame.event);
assert.equal(outcome.status, 'completed');
assert.equal(status, 'completed');
assert.equal(requests.length, 1);
assert.equal(requests[0].tools.length, 0);
assert.equal(frames.filter((e) => e.type === 'tool.start').length, 0);
const started = frames.find((e) => e.type === 'task.started');
assert.equal(started.plan.length, 1);
assert.equal(frames.filter((e) => e.type === 'token').map((e) => e.delta).join(''), '你好！');
assert.ok(frames.some((e) => e.type === 'task.completed'));

// 端到端：疑问句同样单轮直答——不带工具、token 上限放宽、1 步计划（study 平台例外：求讲解要出可视化产物）
const qEvents = createEventBus();
const qOutcome = await runTask({
  taskId: 'ask-1',
  input: { platform: 'teaching', intent: 'general-task', prompt: '什么是机器学习', kbBaseIds: [], sandbox: 'workspace-write', user: { id: 'u1', name: '学生', role: 'student' } },
  events: qEvents,
  checkpoints: { load: () => undefined, save: () => {} },
  tools: {},
  gate: { ask: async () => { throw new Error('疑问不应触发审批'); } },
  router: { pick: () => provider },
  sandbox: { paths: {}, mode: 'workspace-write', resolveWrite: (p) => p, resolveRead: (p) => p },
  memory: '',
  isCancelled: () => false,
  onStatus: () => {},
}, new Map());
const qFrames = qEvents.log('ask-1').map((frame) => frame.event);
assert.equal(qOutcome.status, 'completed');
assert.equal(requests.length, 2);
assert.equal(requests[1].tools.length, 0);
assert.equal(requests[1].maxOutputTokens, 1200);
assert.equal(qFrames.find((e) => e.type === 'task.started').plan.length, 1);
console.log('greeting-test: ok');
