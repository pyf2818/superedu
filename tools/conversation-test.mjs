/**
 * 对话记录（服务端唯一真相）验证：
 *   1) 一段对话真的落在服务端，答句由服务端从事件流补齐（浏览器关掉也不缺答）；
 *   2) 删除是级联的：记录、任务快照、事件帧、回放一起没了，删完不会再从任何入口冒出来；
 *   3) 记录跟着工作空间走：换目录换一套列表，换回来还在；
 *   4) 归属边界：别人的对话读不到也删不掉。
 *
 * 断言都落在可核对的事实上：HTTP 状态码、落盘文件内容、列表长度。
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const MODEL_STUB = resolve(process.cwd(), 'tools/fixtures/model-stub.cjs');
const root = mkdtempSync(join(tmpdir(), 'conv-app-'));
const other = join(root, 'space-b');
mkdirSync(other, { recursive: true });

// 绑定策略默认只放开主目录子树：把临时工作区显式放行，测试不依赖机器上的家目录布局
process.env.SUPEREDU_WORKSPACE_ROOTS = root;

let pass = 0;
let fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass += 1; console.log('  ✓ ' + name); }
  else { fail += 1; console.log('  ✗ ' + name + (extra ? '  → ' + extra : '')); }
}

const { createApp } = await import('../services/api/src/app.ts');
const app = createApp({ dataDir: join(root, 'data'), workspaceRoot: root, env: { SUPEREDU_MODEL_MODULE: MODEL_STUB } });
const server = createServer((req, res) => { app.router.handle(req, res).catch(() => res.writeHead(500).end('boom')); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const api = 'http://127.0.0.1:' + server.address().port + '/api/v1';

const call = async (method, path, body, cookie) => {
  const res = await fetch(api + path, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  return { status: res.status, data };
};
const cookieOf = (res) => (res.headers.get('set-cookie') ?? '').split(';')[0];
const TERMINAL = ['completed', 'failed', 'cancelled', 'needs_revision'];

async function waitTask(taskId, cookie, timeoutMs = 30000) {
  const started = Date.now();
  let status = 'unknown';
  while (Date.now() - started < timeoutMs) {
    const res = await call('GET', '/tasks/' + taskId, undefined, cookie);
    if (res.status === 200) {
      status = res.data.status;
      if (TERMINAL.includes(status)) return status;
    } else if (res.status === 404) return 'gone';
    await new Promise((r) => setTimeout(r, 150));
  }
  return status;
}

/** 走一遍界面真实链路：建对话 → 交任务 → 追加问句（答句由服务端补） */
async function runRound(cookie, prompt, agent = '#/teaching') {
  const created = await call('POST', '/conversations', { agent, platform: 'teaching' }, cookie);
  const id = created.data?.conversation?.id ?? '';
  const task = await call('POST', '/tasks', { platform: 'teaching', prompt, kbBaseIds: [] }, cookie);
  const taskId = task.data?.taskId ?? '';
  await call('POST', '/conversations/' + id + '/turns', { role: 'user', content: prompt, taskId }, cookie);
  const status = await waitTask(taskId, cookie);
  return { id, taskId, status };
}

console.log('\n[1] 未登录与建对话');
ok('未登录读列表被拒（401）', (await call('GET', '/conversations')).status === 401);
ok('未登录建对话被拒（401）', (await call('POST', '/conversations', { agent: '#/teaching' })).status === 401);

const reg = await fetch(api + '/auth/register', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ account: 't.conv', password: 'Conv#20260101', name: '王老师', role: 'teacher' }),
});
const cookie = cookieOf(reg);
ok('教师注册成功', reg.status === 201 && Boolean(cookie));

const empty = await call('GET', '/conversations', undefined, cookie);
ok('新账号列表为空', empty.status === 200 && (empty.data.items ?? []).length === 0);
ok('列表回带服务端判定的工作区', empty.data.workspace === root, String(empty.data.workspace));

console.log('\n[2] 一轮对话入档：问句由界面写，答句由服务端补');
const round1 = await runRound(cookie, '把「函数的定义与调用」做成单文件 HTML 课件');
ok('任务跑到终态', TERMINAL.includes(round1.status), 'status=' + round1.status);
const detail1 = await call('GET', '/conversations/' + round1.id, undefined, cookie);
const turns1 = detail1.data?.conversation?.turns ?? [];
ok('对话里有用户问句', turns1.some((t) => t.role === 'user' && t.content.includes('函数的定义')), JSON.stringify(turns1.map((t) => t.role)));
ok('服务端自动补上了助手答句', turns1.some((t) => t.role === 'assistant' && t.content.length > 0), JSON.stringify(turns1.map((t) => t.role)));
ok('标题取自首轮问句', (detail1.data?.conversation?.title ?? '').includes('函数的定义'), String(detail1.data?.conversation?.title));
const listed = await call('GET', '/conversations', undefined, cookie);
ok('列表能看到这条对话', (listed.data.items ?? []).some((i) => i.id === round1.id));
ok('列表条目带轮次数', (listed.data.items ?? []).find((i) => i.id === round1.id)?.turnCount === turns1.length);

console.log('\n[3] 同一轮写两遍不重复入档（前端与服务端各写一次是常态）');
const dup = await call('POST', '/conversations/' + round1.id + '/turns',
  { role: 'assistant', content: '重复写一遍的答句', taskId: round1.taskId }, cookie);
ok('重复写返回 200', dup.status === 200);
const afterDup = await call('GET', '/conversations/' + round1.id, undefined, cookie);
ok('轮次数没变', (afterDup.data?.conversation?.turns ?? []).length === turns1.length,
  'turns=' + (afterDup.data?.conversation?.turns ?? []).length);

console.log('\n[4] 删除是级联的：记录 / 任务 / 事件帧 / 回放一起清');
const framesFile = join(root, '.data', 'frames.jsonl');
ok('删除前事件帧已落盘', existsSync(framesFile) && readFileSync(framesFile, 'utf8').includes(round1.taskId));
ok('删除前任务详情可读', (await call('GET', '/tasks/' + round1.taskId, undefined, cookie)).status === 200);
const replay1 = await call('GET', '/tasks/' + round1.taskId + '/replay', undefined, cookie);
ok('回放读的是落盘事件帧（不是内存兜底）', replay1.status === 200 && replay1.data?.source === 'frames.jsonl',
  'source=' + replay1.data?.source);
const del = await call('DELETE', '/conversations/' + round1.id, undefined, cookie);
ok('删除返回 200 并列出被清任务', del.status === 200 && (del.data.purgedTasks ?? []).includes(round1.taskId), JSON.stringify(del.data));
ok('对话条目读不到了（404）', (await call('GET', '/conversations/' + round1.id, undefined, cookie)).status === 404);
ok('列表不再包含它', !(await call('GET', '/conversations', undefined, cookie)).data.items.some((i) => i.id === round1.id));
ok('任务快照被内核忘掉（404）', (await call('GET', '/tasks/' + round1.taskId, undefined, cookie)).status === 404, 'status=' + (await call('GET', '/tasks/' + round1.taskId, undefined, cookie)).status);
ok('任务回放也 404', (await call('GET', '/tasks/' + round1.taskId + '/replay', undefined, cookie)).status === 404);
ok('落盘事件帧里不再有该任务', !readFileSync(framesFile, 'utf8').includes(round1.taskId));
ok('任务列表不再列出它', !(await call('GET', '/tasks', undefined, cookie)).data.items.some((t) => t.id === round1.taskId));
ok('落盘文件里没有这条对话', !readFileSync(join(root, 'data', 'conversations.json'), 'utf8').includes(round1.id));

console.log('\n[5] 记录跟着工作空间走：换目录换一套，换回来还在');
const keep = await runRound(cookie, '第二节：参数与作用域');
ok('默认空间下有一条对话', (await call('GET', '/conversations', undefined, cookie)).data.items.some((i) => i.id === keep.id));
const bindB = await call('POST', '/workspace/bind', { path: other }, cookie);
ok('绑定到另一个目录成功', bindB.status === 200 && bindB.data.bound === true, JSON.stringify(bindB.data));
const inB = await call('GET', '/conversations', undefined, cookie);
ok('换目录后看不到原目录的记录', inB.status === 200 && (inB.data.items ?? []).every((i) => i.id !== keep.id), JSON.stringify(inB.data.items));
ok('换目录后原记录按「不存在」处理（界面不会挂着别的空间的对话）',
  (await call('GET', '/conversations/' + keep.id, undefined, cookie)).status === 404);
const roundB = await runRound(cookie, '在 B 目录里备课');
ok('新目录下的对话独立成一条', (await call('GET', '/conversations', undefined, cookie)).data.items.some((i) => i.id === roundB.id));
const unbind = await call('POST', '/workspace/unbind', {}, cookie);
ok('解绑回到默认工作区', unbind.status === 200 && unbind.data.bound === false);
const back = await call('GET', '/conversations', undefined, cookie);
ok('回到原目录，原对话还在（记录不跟浏览器走）', (back.data.items ?? []).some((i) => i.id === keep.id));
ok('回到原目录后原记录又能读到', (await call('GET', '/conversations/' + keep.id, undefined, cookie)).status === 200);
ok('B 目录的对话不会串到这里', (back.data.items ?? []).every((i) => i.id !== roundB.id));

console.log('\n[6] 清空本空间');
await runRound(cookie, '第三节：返回值');
const beforeClear = (await call('GET', '/conversations', undefined, cookie)).data.items ?? [];
ok('清空前有若干条', beforeClear.length >= 2, 'count=' + beforeClear.length);
const cleared = await call('DELETE', '/conversations', undefined, cookie);
ok('清空返回被删条目', cleared.status === 200 && (cleared.data.removed ?? []).length === beforeClear.length, JSON.stringify(cleared.data.removed));
ok('清空后列表为空', ((await call('GET', '/conversations', undefined, cookie)).data.items ?? []).length === 0);
ok('清空后落盘文件不含这些条目', !beforeClear.some((i) => readFileSync(join(root, 'data', 'conversations.json'), 'utf8').includes(i.id)));

console.log('\n[7] 归属边界');
const mine = await runRound(cookie, '只有我能看的对话');
const regOther = await fetch(api + '/auth/register', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ account: 't.other', password: 'Othr#20260101', name: '李老师', role: 'teacher' }),
});
const otherCookie = cookieOf(regOther);
ok('别人的对话读不到（404）', (await call('GET', '/conversations/' + mine.id, undefined, otherCookie)).status === 404);
ok('别人的对话删不掉（404）', (await call('DELETE', '/conversations/' + mine.id, undefined, otherCookie)).status === 404);
ok('别人的列表里没有它', !(await call('GET', '/conversations', undefined, otherCookie)).data.items.some((i) => i.id === mine.id));
ok('不能往别人的对话里追加轮次（404）', (await call('POST', '/conversations/' + mine.id + '/turns', { role: 'user', content: '串一段' }, otherCookie)).status === 404);
ok('自己的列表仍能看到（未被越权删除）', (await call('GET', '/conversations', undefined, cookie)).data.items.some((i) => i.id === mine.id));
const guest = await fetch(api + '/auth/guest', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'teacher' }),
});
const guestCookie = cookieOf(guest);
const guestConv = await call('POST', '/conversations', { agent: '#/teaching', platform: 'teaching' }, guestCookie);
ok('游客也能建对话（试用同样要有记录）', guestConv.status === 201 && Boolean(guestConv.data.conversation?.id));
ok('游客的对话按游客工作区隔离', guestConv.data.conversation.workspacePath !== root);

console.log('\n[8] 游客登出：前文清掉、试用记录留着');
const guestSession = await call('POST', '/sessions', { platform: 'teaching' }, guestCookie);
const guestSessionId = guestSession.data?.session?.id ?? '';
ok('游客会话前文建好了', guestSession.status === 201 && Boolean(guestSessionId));
ok('游客前文在内存里', Boolean(app.sessions.get(guestSessionId)));
const guestOut = await call('POST', '/auth/logout', {}, guestCookie);
ok('游客登出返回 200', guestOut.status === 200, 'status=' + guestOut.status);
ok('游客登出后前文被清掉（试用内容不留在内存里）', !app.sessions.get(guestSessionId));
ok('游客登出后对话记录仍落在盘上（试用数据不随登出丢）',
  readFileSync(join(root, 'data', 'conversations.json'), 'utf8').includes(guestConv.data.conversation.id));

server.close();
try { rmSync(root, { recursive: true, force: true }); } catch { /* 留给系统临时目录回收 */ }

console.log('\n结果：' + (fail ? '✗ 失败 ' + fail + ' 项' : '✓ 全部通过') + '（通过 ' + pass + ' 项）');
if (fail) process.exit(1);
