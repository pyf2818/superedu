/**
 * 会话（连续追问）验证：
 *   1) 前文真的进了模型上下文——这是「真多轮」与「拼提示词」的分水岭；
 *   2) 会话接口端到端可用：建会话 → 发消息 → 任务跑完 → 前文落进会话；
 *   3) 归属与游客边界：别人的会话读不到，游客会话不落盘。
 *
 * 断言都落在可核对的事实上：上下文消息的顺序与内容、HTTP 状态码、磁盘上的会话文件。
 */
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const MODEL_STUB = resolve(process.cwd(), 'tools/fixtures/model-stub.cjs');

import { buildContext } from '../agent-runtime/src/core/context.ts';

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

const USER = { id: 'u-stu-1', name: '小林', role: 'student' };
const step = { id: 's1', title: '讲解栈溢出', acceptance: '讲清楚递归与栈帧', status: 'doing', kind: 'reason' };
const inputOf = (prompt) => ({
  platform: 'study', intent: 'explain', prompt, kbBaseIds: [], sandbox: 'workspace-write', user: USER,
});

console.log('\n[1] 内核接缝：前文进上下文');
const ctx = buildContext({
  input: inputOf('再讲简单点'),
  memory: '',
  citations: [],
  history: [
    { role: 'user', content: '为什么递归会栈溢出？' },
    { role: 'assistant', content: '因为每层调用都要占一帧栈，层数越多越接近上限。' },
  ],
  step,
  maxTokens: 24_000,
});
const idxPriorUser = ctx.messages.findIndex((m) => m.role === 'user' && m.content.includes('栈溢出'));
const idxPriorAssistant = ctx.messages.findIndex((m) => m.role === 'assistant' && m.content.includes('每层调用'));
const idxCurrent = ctx.messages.findIndex((m) => m.role === 'user' && m.content.includes('SUPEREDU_STEP'));
ok('前文的用户消息进了上下文', idxPriorUser >= 0);
ok('前文的助手消息进了上下文', idxPriorAssistant >= 0);
ok('前文排在当前问题之前（顺序不能反）', idxPriorUser >= 0 && idxPriorAssistant >= 0 && idxPriorUser < idxCurrent && idxPriorAssistant < idxCurrent);
ok('当前问题是最后一条', ctx.messages[ctx.messages.length - 1].role === 'user' && ctx.messages[ctx.messages.length - 1].content.includes('SUPEREDU_STEP'));
ok('系统前缀仍在最前（Prompt Cache 稳定前缀不被破坏）', ctx.messages[0].role === 'system');

console.log('\n[2] 长历史走压缩但摘要仍保留前文');
// 压缩阈值：buildContext 的预算下限是 4000 token，历史必须超过它的 0.75 倍才会走压缩
const longHistory = Array.from({ length: 20 }, (_, i) => (
  i % 2 === 0 ? { role: 'user', content: '用户指令' + i + ' '.repeat(300) } : { role: 'assistant', content: '进展' + i + ' '.repeat(300) }
));
const ctxLong = buildContext({
  input: inputOf('继续'), memory: '', citations: [], history: longHistory, step, maxTokens: 4000,
});
ok('长历史触发压缩', ctxLong.compacted === true, 'compacted=' + ctxLong.compacted);
ok('压缩后仍留下可读摘要（不是把前文直接丢掉）', ctxLong.messages.some((m) => m.content.includes('上下文自动压缩摘要')));
ok('压缩后 token 明显下降', ctxLong.estimatedTokens < ctxLong.beforeTokens, ctxLong.beforeTokens + '→' + ctxLong.estimatedTokens);

console.log('\n[3] 会话接口端到端（真 http + 模型替身）');
const { createApp } = await import('../services/api/src/app.ts');
const root = mkdtempSync(join(tmpdir(), 'session-app-'));
const app = createApp({ dataDir: join(root, 'data'), workspaceRoot: root, env: { SUPEREDU_MODEL_MODULE: MODEL_STUB } });
const server = createServer((req, res) => {
  app.router.handle(req, res).catch(() => res.writeHead(500).end('boom'));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const api = 'http://127.0.0.1:' + server.address().port + '/api/v1';
const post = (path, body, cookie) => fetch(api + path, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
  body: JSON.stringify(body ?? {}),
});
const get = (path, cookie) => fetch(api + path, { headers: cookie ? { cookie } : {} });
const cookieOf = (res) => (res.headers.get('set-cookie') ?? '').split(';')[0];

async function waitTask(taskId, cookie, timeoutMs = 30000) {
  const started = Date.now();
  let status = 'unknown';
  // needs_revision 也是终态：产物被标记待修订时任务已经收口，不算还在跑
  const done = ['completed', 'failed', 'cancelled', 'needs_revision'];
  while (Date.now() - started < timeoutMs) {
    const res = await get('/tasks/' + taskId, cookie);
    if (res.status === 200) {
      status = (await res.json()).status;
      if (done.includes(status)) return status;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return status;
}

ok('未登录建会话被拒（401）', (await post('/sessions', { platform: 'study' })).status === 401);

const regRes = await post('/auth/register', { account: 'stu.session', password: 'Study2026x', name: '小林', role: 'student' });
const cookie = cookieOf(regRes);
ok('学生注册成功', regRes.status === 201 && Boolean(cookie));

const createRes = await post('/sessions', { platform: 'study' }, cookie);
const createBody = await createRes.json();
const sessionId = createBody.session?.id ?? '';
ok('建会话返回 201 与会话号', createRes.status === 201 && Boolean(sessionId), JSON.stringify(createBody));
ok('新会话还没有轮次', Array.isArray(createBody.session?.turns) && createBody.session.turns.length === 0);

const noPrompt = await post('/sessions/' + sessionId + '/messages', { prompt: '   ' }, cookie);
ok('空消息被拒（400）', noPrompt.status === 400);

const msgRes = await post('/sessions/' + sessionId + '/messages', { prompt: '为什么递归会栈溢出？' }, cookie);
const msgBody = await msgRes.json();
ok('发消息返回 202 与任务号', msgRes.status === 202 && Boolean(msgBody.taskId), JSON.stringify(msgBody));
ok('返回的事件流地址指向该任务', msgBody.stream === '/api/v1/tasks/' + msgBody.taskId + '/stream', String(msgBody.stream));

const status1 = await waitTask(msgBody.taskId, cookie);
ok("第一轮任务跑到终态", ["completed", "needs_revision", "failed"].includes(status1), "status=" + status1);

const sessionAfter1 = await (await get('/sessions/' + sessionId, cookie)).json();
const turns1 = sessionAfter1.session?.turns ?? [];
ok('会话里有本轮用户消息', turns1.some((t) => t.role === 'user' && t.content.includes('栈溢出')), JSON.stringify(turns1.map((t) => t.role)));
ok('会话里有本轮助手回答', turns1.some((t) => t.role === 'assistant'), JSON.stringify(turns1.map((t) => t.role)));

console.log('\n[4] 连续追问：第二轮带上第一轮前文');
const planAfter1 = ((await (await get('/tasks/' + msgBody.taskId, cookie)).json()).plan ?? []).length;
const msg2 = await post('/sessions/' + sessionId + '/messages', { prompt: '再讲简单点，用生活例子' }, cookie);
const msg2Body = await msg2.json();
ok('第二轮受理（202）', msg2.status === 202 && Boolean(msg2Body.taskId));
ok('追问接着同一个任务跑（任务号不变）', msg2Body.taskId === msgBody.taskId, msgBody.taskId + ' vs ' + msg2Body.taskId);
const status2 = await waitTask(msg2Body.taskId, cookie);
ok('第二轮任务跑到终态', ['completed', 'needs_revision', 'failed'].includes(status2), 'status=' + status2);
const planAfter2 = ((await (await get('/tasks/' + msgBody.taskId, cookie)).json()).plan ?? []).length;
ok('追问被规划成了新的步骤（计划变长）', planAfter2 > planAfter1, planAfter1 + ' → ' + planAfter2);

const sessionAfter2 = await (await get('/sessions/' + sessionId, cookie)).json();
const turns2 = sessionAfter2.session?.turns ?? [];
ok('会话累积到 4 条（两问两答）', turns2.length === 4, 'turns=' + turns2.length);
ok('轮次顺序是「一问一答」交替', turns2.map((t) => t.role).join(',') === 'user,assistant,user,assistant', turns2.map((t) => t.role).join(','));

console.log('\n[5] 归属与游客边界');
const otherReg = await post('/auth/register', { account: 'stu.other', password: 'Study2026x', name: '小李', role: 'student' });
const otherCookie = cookieOf(otherReg);
ok('另一个学生注册成功', otherReg.status === 201 && Boolean(otherCookie));
ok('别人的会话读不到（404，不泄露是否存在）', (await get('/sessions/' + sessionId, otherCookie)).status === 404);
const crossMsg = await post('/sessions/' + sessionId + '/messages', { prompt: '我要看别人的会话' }, otherCookie);
ok('不能往别人的会话里发消息（404）', crossMsg.status === 404);

// 任务级续跑同样要校验归属：否则学生可以往老师的任务里注入提示词
const crossContinue = await post('/tasks/' + msgBody.taskId + '/messages', { prompt: '我要接管这个任务' }, otherCookie);
ok('不能往别人的任务里追加消息（404）', crossContinue.status === 404, 'status=' + crossContinue.status);
ok('读不到别人的任务详情（404）', (await get('/tasks/' + msgBody.taskId, otherCookie)).status === 404);
ok('不能取消别人的任务（404）', (await post('/tasks/' + msgBody.taskId + '/cancel', {}, otherCookie)).status === 404);
const otherTaskList = await (await get('/tasks', otherCookie)).json();
ok('任务列表只含本人任务', !(otherTaskList.items ?? []).some((t) => t.id === msgBody.taskId));
const ownTaskList = await (await get('/tasks', cookie)).json();
ok('本人任务列表里有自己的任务', (ownTaskList.items ?? []).some((t) => t.id === msgBody.taskId));
ok('不存在的会话同样 404', (await get('/sessions/s-not-exist', cookie)).status === 404);

const guestRes = await post('/auth/guest', { role: 'student' });
const guestCookie = cookieOf(guestRes);
const guestSession = await post('/sessions', { platform: 'study' }, guestCookie);
const guestSessionBody = await guestSession.json();
ok('游客可以建会话（试用也要能连续追问）', guestSession.status === 201 && Boolean(guestSessionBody.session?.id));
const guestMsg = await post('/sessions/' + guestSessionBody.session.id + '/messages', { prompt: '为什么递归会栈溢出？' }, guestCookie);
ok('游客可以发消息', guestMsg.status === 202);

const sessionFile = join(root, 'data', 'sessions.json');
const persisted = existsSync(sessionFile) ? JSON.parse(readFileSync(sessionFile, 'utf8')) : { sessions: [] };
ok('正式会话已落盘', persisted.sessions.some((s) => s.id === sessionId));
ok('游客会话不落盘（游客数据不入库）', !persisted.sessions.some((s) => s.id === guestSessionBody.session.id));

server.close();
// 临时目录清理可能撞上仍被占用的浏览器 profile 锁：清理失败不算测试失败
try { rmSync(root, { recursive: true, force: true }); } catch { /* 留给系统临时目录回收 */ }

console.log('\n结果：' + (fail ? '✗ 失败 ' + fail + ' 项' : '✓ 全部通过') + '（通过 ' + pass + ' 项）');
if (fail) process.exit(1);
