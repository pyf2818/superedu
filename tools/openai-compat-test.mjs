/**
 * OpenAI 兼容协议端到端验证：起一个「严格配对校验」的 mock 网关，
 * 证明 serializeMessages 发出的请求体能通过 OpenAI / DeepSeek / 通义这一级别的校验。
 *
 * 网关校验两条不变量（违反即 400，与官方文档一致）：
 *  1. role=tool 必须带 tool_call_id，且对应前面某条 assistant.tool_calls[].id
 *  2. assistant.tool_calls 的每个 id 必须有一条 tool 响应，且只回一次
 *
 * 用法：node tools/openai-compat-test.mjs
 */
import { createServer } from 'node:http';
import { createOpenAiCompatProvider } from '../agent-runtime/src/models/openai-compat.ts';

let pass = 0;
const fails = [];
function ok(cond, name) {
  if (cond) pass += 1;
  else fails.push(name);
}

/** 严格网关的校验函数，独立于被测代码，按协议规则实现 */
function validateWire(messages) {
  let pending = null;
  const answered = new Set();
  for (const m of messages) {
    if (m.role === 'tool') {
      if (typeof m.tool_call_id !== 'string' || !m.tool_call_id) return 'tool message missing tool_call_id';
      if (!pending || !pending.includes(m.tool_call_id)) return 'tool message is not a response to preceding tool_calls';
      if (answered.has(m.tool_call_id)) return 'duplicate tool response for ' + m.tool_call_id;
      answered.add(m.tool_call_id);
    } else if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
      if (pending && pending.some((id) => !answered.has(id))) return 'unanswered tool_calls';
      pending = m.tool_calls.map((tc) => tc.id);
      if (pending.some((id) => !id)) return 'tool_calls with empty id';
      answered.clear();
    }
  }
  if (pending && pending.some((id) => !answered.has(id))) return 'unanswered tool_calls at end';
  return '';
}

const seen = [];
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const parsed = JSON.parse(body || '{}');
    const wire = parsed.messages ?? [];
    seen.push(wire);
    const err = validateWire(wire);
    if (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: err, type: 'invalid_request_error' } }));
      return;
    }
    // 合法请求：回一个最简 SSE 流，让 provider 走完解析路径
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const isReasoningMode = wire.some((m) => m.role === 'user' && String(m.content).includes('REASONING_MODE'));
    if (isReasoningMode) {
      // 模拟 DeepSeek 思考模式：先吐 reasoning_content，再发起工具调用
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { reasoning_content: '让我逐步推导：先确认前提，再代入公式' }, finish_reason: null }] }) + '\n\n');
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call-r', function: { name: 'kb.search', arguments: '{}' } }] }, finish_reason: null }] }) + '\n\n');
    } else {
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: '网关放行' }, finish_reason: null }] }) + '\n\n');
    }
    res.write('data: [DONE]\n\n');
    res.end();
  });
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const url = 'http://127.0.0.1:' + port + '/v1/chat/completions';
const provider = createOpenAiCompatProvider({
  id: 'strict-mock', label: '严格网关替身', baseUrl: 'http://127.0.0.1:' + port + '/v1',
  model: 'mock', capabilities: ['reasoning.long'],
});

/** 绕过 serializeMessages 直接发裸请求：用来证明 mock 网关的校验确实生效 */
async function postRaw(messages) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'mock', messages, stream: true }),
  });
  return res.status;
}

/** 走 provider（会经过 serializeMessages），同时记录实际发出的 wire */
async function call(messages) {
  const before = seen.length;
  let text = '';
  let reason = '';
  for await (const chunk of provider.stream({ capability: 'reasoning.long', messages, tools: [] })) {
    if (chunk.type === 'delta') text += chunk.text;
    if (chunk.type === 'done') reason = chunk.reason;
  }
  return { text, reason, wire: seen[before] };
}

// 1. mock 网关确实在校验：裸的破损请求必须被 400 挡住（不经过序列化层）
ok(await postRaw([{ role: 'assistant', content: '', tool_calls: [{ id: 'call-a', type: 'function', function: { name: 'kb.search', arguments: '{}' } }] }]) === 400, '裸悬空 tool_calls 被严格网关拒绝（证明校验生效）');
ok(await postRaw([{ role: 'tool', tool_call_id: 'call-a', content: '孤儿' }]) === 400, '裸孤儿 tool 消息被严格网关拒绝');

// 2. 完整配对：原生协议放行
const good = await call([
  { role: 'assistant', content: '', toolCalls: [{ id: 'call-a', name: 'kb.search', args: {} }] },
  { role: 'tool', name: 'kb.search', toolCallId: 'call-a', content: '命中 2 条' },
]);
ok(good.reason === 'stop' && good.text === '网关放行', '完整配对走原生协议并放行');
ok(good.wire[0].tool_calls?.[0]?.id === 'call-a' && good.wire[1].tool_call_id === 'call-a', '网关看到的是原生 tool_calls / tool_call_id');

// 3. 缺 id 的破损对：序列化层成对降级后放行
const repaired = await call([
  { role: 'assistant', content: '', toolCalls: [{ id: 'call-b', name: 'fs.read', args: {} }] },
  { role: 'tool', name: 'fs.read', content: '文件内容' },
]);
ok(repaired.reason === 'stop' && repaired.text === '网关放行', '缺 id 的破损对降级后仍被放行');
ok(!repaired.wire.some((m) => m.role === 'tool'), '降级后请求体里没有独立 tool 消息');
ok(String(repaired.wire[0].content).includes('fs.read'), '降级后调用意图仍留在正文里，模型看得见');

// 4. 孤儿 tool（压缩剪枝常见）：转文本后放行
const orphan = await call([{ role: 'tool', name: 'kb.search', toolCallId: 'orphan', content: '孤儿结果' }]);
ok(orphan.reason === 'stop' && !orphan.wire.some((m) => m.role === 'tool'), '孤儿 tool 消息转文本后放行');

// 5. DeepSeek 思考模式：reasoning_content 作为独立 chunk 吐出，不混进正文
const thoughtChunks = [];
let answerText = '';
for await (const chunk of provider.stream({
  capability: 'reasoning.long',
  messages: [{ role: 'user', content: 'REASONING_MODE 请解答' }],
  tools: [],
})) {
  if (chunk.type === 'reasoning') thoughtChunks.push(chunk.text);
  if (chunk.type === 'delta') answerText += chunk.text;
}
ok(thoughtChunks.join('').includes('逐步推导'), 'reasoning_content 作为独立 reasoning chunk 吐出');
ok(answerText === '', '思考链不混进正文 token 流');
const thoughtWire = seen[seen.length - 1];
ok(thoughtWire.length >= 1, '思考模式的请求已发到网关');

// 6. 下一轮原样回传 reasoning_content（工具轮 + 纯文本轮都要带，否则 DeepSeek 400）
const roundTrip = await call([
  { role: 'user', content: '上一问' },
  { role: 'assistant', content: '', reasoning: '上轮思考原文：A 推出 B', toolCalls: [{ id: 'call-r', name: 'kb.search', args: {} }] },
  { role: 'tool', name: 'kb.search', toolCallId: 'call-r', content: '结果' },
]);
ok(roundTrip.wire[1].reasoning_content === '上轮思考原文：A 推出 B', '工具轮原样回传 reasoning_content');
const textRoundTrip = await call([
  { role: 'user', content: '上一问' },
  { role: 'assistant', content: '上轮回答', reasoning: '纯文本轮也有一段思考' },
]);
ok(textRoundTrip.wire[1].reasoning_content === '纯文本轮也有一段思考', '纯文本轮也回传 reasoning_content（含未调用工具的轮次）');

// 7. 所有经过序列化层的请求都满足配对不变量（跳过前两条裸请求）
for (const wire of seen.slice(2)) ok(validateWire(wire) === '', '请求体满足配对不变量：' + wire.map((m) => m.role).join('→'));

// 8. 取消回归（缺陷 4）：取消后不再发起第二次请求
// 8a. 已取消的 signal：重试循环开头直接拦截，一次请求都不发
// 8b. 首个请求 503 后退避期间取消：退避醒来必须查 signal，绝不发出第二次
{
  let requests = 0;
  const cancelServer = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      requests += 1;
      // 延迟 200ms 回 503，保证取消落在「400ms 退避窗口」内而不是请求飞行中
      setTimeout(() => {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'overloaded' } }));
      }, 200);
    });
  });
  await new Promise((r) => cancelServer.listen(0, '127.0.0.1', r));
  const cancelProvider = createOpenAiCompatProvider({
    id: 'cancel-mock', label: '取消回归', baseUrl: 'http://127.0.0.1:' + cancelServer.address().port,
    model: 'mock', capabilities: ['fast.chat'],
  });
  const collect = (signal) => (async () => {
    let reason = '';
    let message = '';
    for await (const chunk of cancelProvider.stream({
      capability: 'fast.chat',
      messages: [{ role: 'user', content: 'hi' }],
      tools: [],
      signal,
    })) {
      if (chunk.type === 'done') { reason = chunk.reason; message = chunk.message ?? ''; }
    }
    return { reason, message };
  })();

  const preAborted = new AbortController();
  preAborted.abort();
  const early = await collect(preAborted.signal);
  ok(early.reason === 'error' && /取消/.test(early.message), '已取消的 signal 如实回报取消，不发起任何请求');
  ok(requests === 0, '取消发生在第一个请求之前：服务端 0 次请求（实际 ' + requests + ' 次）');

  const midCtrl = new AbortController();
  const consume = collect(midCtrl.signal);
  // 退避窗口（400ms）内取消：r() 必须在超时回调里显式调用，主流程才能继续
  await new Promise((r) => setTimeout(() => { midCtrl.abort(); r(); }, 350));
  const mid = await consume;
  ok(mid.reason === 'error' && /取消/.test(mid.message), '退避期间取消如实回报取消，不冒充「服务不可用」');
  ok(requests === 1, '取消后不再发起第二次请求（服务端共 1 次，实际 ' + requests + ' 次）');
  cancelServer.close();
}

server.close();
if (fails.length) {
  console.error('✘ 失败 ' + fails.length + ' 项：\n' + fails.map((f) => '  - ' + f).join('\n'));
  process.exitCode = 1;
} else {
  console.log('✓ OpenAI 严格网关端到端通过（' + pass + '/' + pass + '）');
}
