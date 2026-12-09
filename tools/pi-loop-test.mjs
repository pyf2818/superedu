/**
 * pi 内核移植层的自测：不连模型、不连浏览器，用假 streamFn 验证循环语义是否与上游一致。
 * 覆盖：并行工具 + 结果按序 / 审批拦截 / terminate 收束 / 插话(steering) / 未知工具 / 抛错转结果 / 轮数上限。
 */
import { runPiLoop } from '../agent-runtime/src/core/pi-loop.ts';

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

const text = (t) => ({ role: 'user', content: t, timestamp: Date.now() });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 假模型：按脚本逐轮返回，脚本项 = { text?, calls? } */
function scriptedStream(script) {
  let turn = 0;
  return async function* stream() {
    const step = script[Math.min(turn, script.length - 1)];
    turn += 1;
    if (step.text) yield { type: 'delta', text: step.text };
    for (const call of step.calls ?? []) yield { type: 'tool_call', call };
  };
}

const tool = (name, fn, extra = {}) => ({ name, description: name, execute: fn, ...extra });

async function caseParallel() {
  console.log('\n[1] 并行工具 + 结果按声明顺序回灌');
  const order = [];
  const tools = [
    tool('slow', async () => {
      await sleep(60);
      order.push('slow');
      return { content: 'slow-done' };
    }),
    tool('fast', async () => {
      await sleep(5);
      order.push('fast');
      return { content: 'fast-done' };
    }),
  ];
  const stream = scriptedStream([
    { calls: [
      { id: 'c1', name: 'slow', arguments: {} },
      { id: 'c2', name: 'fast', arguments: {} },
    ] },
    { text: '完成' },
  ]);
  const events = [];
  const messages = await runPiLoop([text('跑两个工具')], { systemPrompt: 's', messages: [], tools }, { tools, streamFn: stream }, (e) => events.push(e));

  check('两个工具真的并发（快的先完成）', order.join(',') === 'fast,slow', '完成顺序=' + order.join(','));
  const results = messages.filter((m) => m.role === 'toolResult');
  check('结果按声明顺序回灌', results.map((m) => m.toolName).join(',') === 'slow,fast', results.map((m) => m.toolName).join(','));
  check('每个工具都有 start/end 事件', events.filter((e) => e.type === 'tool_execution_start').length === 2 && events.filter((e) => e.type === 'tool_execution_end').length === 2);
  check('循环最终收束到 agent_end', events.at(-1).type === 'agent_end');
}

async function caseBlocked() {
  console.log('\n[2] 审批钩子拦截（对应本仓 ApprovalGate）');
  let executed = false;
  const tools = [tool('submit', async () => {
    executed = true;
    return { content: 'submitted' };
  })];
  const stream = scriptedStream([
    { calls: [{ id: 'c1', name: 'submit', arguments: { amount: 100 } }] },
    { text: '被拦截，已停止' },
  ]);
  const messages = await runPiLoop([text('提交')], { systemPrompt: 's', messages: [], tools }, {
    tools,
    streamFn: stream,
    beforeToolCall: (ctx) => (ctx.toolCall.name === 'submit' ? { block: true, reason: '需要人工确认，已拦截' } : undefined),
  }, () => {});

  const result = messages.find((m) => m.role === 'toolResult');
  check('被拦截的工具没有真正执行', executed === false);
  check('拦截原因作为 isError 结果回灌模型', result?.isError === true && result.content.includes('人工确认'), result?.content);
}

async function caseTerminate() {
  console.log('\n[3] terminate 收束：全部工具要求收束时不再空转一轮');
  const tools = [tool('done', async () => ({ content: '已交卷', terminate: true }))];
  let calls = 0;
  const stream = async function* () {
    calls += 1;
    yield { type: 'tool_call', call: { id: 'c' + calls, name: 'done', arguments: {} } };
  };
  const events = [];
  const messages = await runPiLoop([text('交卷')], { systemPrompt: 's', messages: [], tools }, { tools, streamFn: stream }, (e) => events.push(e));

  check('只调了一次模型（没有多余轮次）', calls === 1, '模型调用=' + calls);
  check('收束后仍有 agent_end', events.at(-1).type === 'agent_end');
  check('产物里有 toolResult', messages.some((m) => m.role === 'toolResult'));
}

async function caseSteering() {
  console.log('\n[4] 插话（steering）：工具跑完后插入用户新指令');
  const queue = [{ role: 'user', content: '顺便看下截止时间', timestamp: Date.now() }];
  const seen = [];
  const tools = [tool('look', async () => ({ content: 'ok' }))];
  let turn = 0;
  const stream = async function* (context) {
    turn += 1;
    seen.push(context.messages.filter((m) => m.role === 'user').map((m) => m.content).join('|'));
    if (turn === 1) yield { type: 'tool_call', call: { id: 'c1', name: 'look', arguments: {} } };
    else yield { type: 'delta', text: '好的' };
  };
  await runPiLoop([text('查报名')], { systemPrompt: 's', messages: [], tools }, {
    tools,
    streamFn: stream,
    getSteeringMessages: () => queue.splice(0, queue.length),
  }, () => {});

  check('第二轮模型看到了插入的用户消息', (seen[1] ?? '').includes('截止时间'), seen[1]);
}

async function caseErrors() {
  console.log('\n[5] 未知工具与工具抛错都转成结果，不让循环崩');
  const tools = [tool('boom', async () => {
    throw new Error('设备未连接');
  })];
  const stream = scriptedStream([
    { calls: [
      { id: 'c1', name: 'ghost', arguments: {} },
      { id: 'c2', name: 'boom', arguments: {} },
    ] },
    { text: '收到失败信息' },
  ]);
  const messages = await runPiLoop([text('试错')], { systemPrompt: 's', messages: [], tools }, { tools, streamFn: stream }, () => {});
  const results = messages.filter((m) => m.role === 'toolResult');
  check('未知工具给出明确错误', results[0]?.isError === true && results[0].content.includes('未知工具'), results[0]?.content);
  check('抛错被转成失败结果', results[1]?.isError === true && results[1].content.includes('设备未连接'), results[1]?.content);
}

async function caseBudget() {
  console.log('\n[6] 轮数上限：模型无限调工具时必须停下并如实报告');
  const tools = [tool('again', async () => ({ content: '再试一次' }))];
  const stream = async function* () {
    yield { type: 'tool_call', call: { id: 'x', name: 'again', arguments: {} } };
  };
  const messages = await runPiLoop([text('死循环')], { systemPrompt: 's', messages: [], tools }, { tools, streamFn: stream, maxTurns: 3 }, () => {});
  const last = messages.at(-1);
  const realTurns = messages.filter((m) => m.role === 'assistant' && !m.content.includes('轮数上限')).length;
  check('在 3 轮后停止', realTurns === 3, '真实模型轮次=' + realTurns);
  check('停止原因写进了消息', last?.role === 'assistant' && last.content.includes('轮数上限'), last?.content);
}

async function caseTransform() {
  console.log('\n[7] transformContext：压缩/检索注入只改「发给模型的那份」');
  const tools = [];
  let sawInjected = false;
  const stream = async function* (context) {
    sawInjected = context.messages.some((m) => m.content.includes('[注入]'));
    yield { type: 'delta', text: 'ok' };
  };
  const messages = await runPiLoop([text('问')], { systemPrompt: 's', messages: [], tools }, {
    tools,
    streamFn: stream,
    transformContext: (msgs) => [...msgs, { role: 'system', content: '[注入] 检索片段', timestamp: Date.now() }],
  }, () => {});
  check('模型侧看到了注入内容', sawInjected);
  check('会话记录里没有被注入的伪造消息', messages.every((m) => !m.content.includes('[注入]')));
}

async function caseBlockTerminate() {
  console.log('\n[8] 被拦截也能收束：block + terminate 时不再多调一轮模型');
  const tools = [tool('danger', async () => ({ content: 'never' }))];
  let calls = 0;
  const stream = async function* () {
    calls += 1;
    yield { type: 'tool_call', call: { id: 'c1', name: 'danger', arguments: {} } };
  };
  await runPiLoop([text('危险操作')], { systemPrompt: 's', messages: [], tools }, {
    tools,
    streamFn: stream,
    beforeToolCall: () => ({ block: true, reason: 'L4 永久禁止', terminate: true }),
  }, () => {});
  check('拦截并收束，模型只被调用 1 次', calls === 1, '模型调用=' + calls);
}

async function caseAfterOverride() {
  console.log('\n[9] afterToolCall 是逐字段覆盖（不是整体替换）');
  const tools = [tool('make', async () => ({ content: '草稿正文' }))];
  let calls = 0;
  const stream = async function* () {
    calls += 1;
    if (calls === 1) yield { type: 'tool_call', call: { id: 'c1', name: 'make', arguments: {} } };
    else yield { type: 'delta', text: '收到' };
  };
  const messages = await runPiLoop([text('生成')], { systemPrompt: 's', messages: [], tools }, {
    tools,
    streamFn: stream,
    afterToolCall: ({ toolCall }) => (toolCall.name === 'make' ? { content: '草稿正文（校验：通过）', terminate: true } : undefined),
  }, () => {});
  const result = messages.find((m) => m.role === 'toolResult');
  check('内容被覆盖成校验后的版本', result?.content === '草稿正文（校验：通过）', result?.content);
  check('覆盖里的 terminate 生效（只调 1 次模型）', calls === 1, '模型调用=' + calls);
}

async function caseEventShape() {
  console.log('\n[10] 事件形状对齐上游：message_update 逐段 + turn_end 带工具结果');
  const tools = [tool('look', async () => ({ content: 'ok' }))];
  const stream = scriptedStream([
    { text: '先看一眼', calls: [{ id: 'c1', name: 'look', arguments: {} }] },
    { text: '看完了' },
  ]);
  const events = [];
  await runPiLoop([text('看看')], { systemPrompt: 's', messages: [], tools }, { tools, streamFn: stream }, (e) => events.push(e));
  check('文本以 message_update 广播', events.some((e) => e.type === 'message_update' && e.delta === '先看一眼'));
  const ends = events.filter((e) => e.type === 'turn_end');
  check('每轮都有 turn_end', ends.length === 2, 'turn_end 数=' + ends.length);
  check('带工具的那一轮 turn_end 里有 toolResults', ends[0]?.toolResults?.length === 1, '第一条 turn_end 工具结果=' + (ends[0]?.toolResults?.length ?? 0));
}

const cases = [caseParallel, caseBlocked, caseTerminate, caseSteering, caseErrors, caseBudget, caseTransform, caseBlockTerminate, caseAfterOverride, caseEventShape];
for (const run of cases) await run();

console.log('\n结果：通过 ' + pass + ' 项，失败 ' + fail.length + ' 项' + (fail.length ? '（' + fail.join('、') + '）' : ''));
process.exit(fail.length ? 1 : 0);