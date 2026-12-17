/**
 * G4 自测：L3 动作的「挂起 → 人工放行/拒绝 → 继续或停」。
 *
 * 这一组要证明的是「不点头就不交」，而不是「接口返回 200」：
 *  - 拒绝：报告 denied，夹具站点的服务端回报数量不变（真的没提交）；
 *  - 批准：报告 completed，站点收到回报（真的提交了）；
 *  - 超时：不处理就自动按拒绝，仍然没提交；
 *  - 越权：学生批不了；拿别人的 runId 也批不了。
 */
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../services/api/src/app.ts';
import { createGuiApprovalBroker } from '../agent-runtime/src/tools/gui/approvals.ts';

const checks = [];
function record(name, ok, detail = '') {
  checks.push({ name, ok });
  console.log('  ' + (ok ? '\u2713' : '\u2717') + ' ' + name + (detail ? '  — ' + detail : ''));
}

// ---- [1] broker 单元：放行 / 拒绝 / 超时 / 串单 / 上限 ----
console.log('\n[1] 审批 broker：只认这一单，过期自动拒绝');
{
  const broker = createGuiApprovalBroker({ timeoutMs: 300 });
  const approvePromise = broker.request({ id: 'ap-1', runId: 'r1', action: { name: 'submit', target: '提交' }, url: 'http://x' });
  record('挂起后出现在待审清单', broker.pending('r1').length === 1, broker.pending().map((a) => a.id).join(','));
  record('别的 runId 批不了这一单', broker.decide('r2', 'ap-1', 'approve', 'u').ok === false);
  record('放行后返回 true', (broker.decide('r1', 'ap-1', 'approve', 'zhang.teacher').ok === true) && (await approvePromise) === true);
  record('同一单不能批两次', broker.decide('r1', 'ap-1', 'approve', 'u').ok === false);
  record('已决记录带决定人', broker.list().some((a) => a.id === 'ap-1' && a.status === 'approved' && a.decidedBy === 'zhang.teacher'));

  const rejected = broker.request({ id: 'ap-2', runId: 'r1', action: { name: 'submit' }, url: 'http://x' });
  broker.decide('r1', 'ap-2', 'reject', 'zhang.teacher');
  record('拒绝返回 false', (await rejected) === false);

  const started = Date.now();
  const timedOut = await broker.request({ id: 'ap-3', runId: 'r3', action: { name: 'submit' }, url: 'http://x' });
  record('超时自动按拒绝处理', timedOut === false && Date.now() - started >= 250, String(Date.now() - started) + 'ms');
  record('超时记录为 timeout', broker.list().some((a) => a.id === 'ap-3' && a.status === 'timeout'));

  const many = [];
  for (let i = 0; i < 25; i += 1) many.push(broker.request({ id: 'cap-' + i, runId: 'cap', action: { name: 'submit' }, url: 'http://x' }));
  const results = await Promise.all(many.map((p) => Promise.race([p, Promise.resolve('pending')])));
  record('挂起数量有上限（多余的直接拒绝，不堆积）', results.filter((r) => r === false).length >= 5, '拒绝 ' + results.filter((r) => r === false).length + ' 个');
  broker.settleAll();
}

// ---- 夹具：站点 + 假模型 ----
const hits = [];
const siteServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (url.pathname === '/hit') {
    hits.push(url.search);
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }
  if (url.pathname === '/done') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<html><body><p>提交成功，回执编号 R-001</p></body></html>');
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end([
    '<html><body>',
    '<input id="name" placeholder="姓名">',
    '<input id="cls" placeholder="班级">',
    '<button id="save">提交报名</button>',
    '<script>document.getElementById("save").addEventListener("click", () => {',
    '  fetch("/hit?name=" + encodeURIComponent(document.getElementById("name").value)',
    '    + "&cls=" + encodeURIComponent(document.getElementById("cls").value));',
    "  document.body.insertAdjacentHTML('beforeend', '<p id=\"done\">提交成功，回执编号 R-001</p>');",
    '  location.href = "/done";',
    '});</script>',
    '</body></html>',
  ].join(''));
});
const modelServer = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const body = JSON.parse(raw || '{}');
    const user = [...(body.messages ?? [])].reverse().find((m) => m.role === 'user')?.content ?? '';
    const lineOf = (kw) => String(user).split('\n').find((l) => /^\[g\d+-e\d+\]/.test(l.trim()) && l.includes(kw));
    const blank = (kw) => { const l = lineOf(kw); return l && !/=\s*"[^"]+"/.test(l); };
    let action = { name: 'finish', reason: '没有可做的了' };
    if (blank('姓名')) action = { name: 'type', target: '姓名', text: '小林' };
    else if (blank('班级')) action = { name: 'type', target: '班级', text: '软件2301' };
    else if (lineOf('提交报名')) action = { name: 'submit', target: '提交报名' };
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: JSON.stringify(action) } }] }) + '\n\n');
    res.write('data: [DONE]\n\n');
    res.end();
  });
});

await new Promise((r) => siteServer.listen(0, '127.0.0.1', r));
await new Promise((r) => modelServer.listen(0, '127.0.0.1', r));
const siteUrl = 'http://127.0.0.1:' + siteServer.address().port + '/enroll';

const root = mkdtempSync(join(tmpdir(), 'gui-appr-'));
process.env.SUPEREDU_MODEL_BASE_URL = 'http://127.0.0.1:' + modelServer.address().port;
process.env.SUPEREDU_MODEL_NAME = 'mock-gui';
process.env.SUPEREDU_MODEL_KIND = 'local';

const app = createApp({ workspaceRoot: root, dataDir: join(root, '.data') });
const server = createServer((req, res) => { void app.router.handle(req, res); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;

async function login(account, password) {
  const res = await fetch(base + '/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account, password }),
  });
  return { status: res.status, cookie: String(res.headers.get('set-cookie') ?? '').split(';')[0] };
}
const getJson = async (path, cookie) => {
  const res = await fetch(base + path, { headers: { cookie } });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, body: json };
};
const post = async (path, body, cookie, method = 'POST') => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body ?? {}) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, body: json, text };
};

console.log('\n[2] 前置：登录与站点白名单');
const admin = await login('admin.ict', 'Admin@2026');
const teacher = await login('zhang.teacher', 'Teach@2026');
const student = await login('lin.student', 'Study@2026');
record('三个角色都登录成功', admin.status === 200 && teacher.status === 200 && student.status === 200);
const added = await post('/api/v1/channel/browser/sites', { id: 'appr-fixture', label: '审批夹具', host: '127.0.0.1', port: siteServer.address().port, pathPrefix: '/', note: '测试' }, admin.cookie);
record('夹具站点进白名单', added.status === 201, 'status=' + added.status);

// 把 frames 暴露成可轮询的快照
function openRunLive() {
  const frames = [];
  const controller = new AbortController();
  const done = fetch(base + '/api/v1/channel/browser/gui-runs?stream=1', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: teacher.cookie },
    body: JSON.stringify({ url: siteUrl, goal: '填姓名班级并提交报名' }),
    signal: controller.signal,
  }).then(async (res) => {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        const data = block.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('');
        if (data) frames.push(JSON.parse(data));
      }
    }
    return { frames, last: frames[frames.length - 1] };
  });
  return { done, framesSnapshot: () => frames, abort: () => controller.abort() };
}

/** 等某一类帧出现（执行是异步的，界面就是这么等的） */
const waitForFrame = async (run, type, timeoutMs = 30000) => {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const found = run.framesSnapshot().find((f) => f.type === type);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
};

// ---- [3] 拒绝：不点头就不交 ----
console.log('\n[3] 拒绝：动作被拦下，站点没有收到提交');
{
  const before = hits.length;
  const run = openRunLive();
  const ask = await waitForFrame(run, 'gui.approval_request');
  record('执行到提交时先挂起并广播审批号', Boolean(ask?.approvalId), ask ? ask.action.name + ' → ' + ask.approvalId : '没等到');
  const listRes = await getJson('/api/v1/channel/browser/gui-runs/approvals', teacher.cookie);
  record('待审清单能看到这一单', listRes.status === 200 && listRes.body.pending >= 1, 'pending=' + listRes.body?.pending);
  const wrong = await post('/api/v1/channel/browser/gui-runs/run-other/approvals/' + ask.approvalId, { decision: 'approve' }, teacher.cookie);
  record('拿别人的 runId 批不动（409）', wrong.status === 409 && wrong.body.error === 'run_mismatch', 'status=' + wrong.status + ' ' + wrong.body?.error);
  const studentTry = await post('/api/v1/channel/browser/gui-runs/' + ask.runId + '/approvals/' + ask.approvalId, { decision: 'approve' }, student.cookie);
  record('学生无权审批（403）', studentTry.status === 403, 'status=' + studentTry.status);
  const rejected = await post('/api/v1/channel/browser/gui-runs/' + ask.runId + '/approvals/' + ask.approvalId, { decision: 'reject' }, teacher.cookie);
  record('拒绝成功', rejected.status === 200 && rejected.body.approval.status === 'rejected', 'status=' + rejected.status);
  const final = await run.done;
  record('报告如实写「被拒」而不是完成', final.last?.report?.status === 'denied', String(final.last?.report?.status));
  record('站点没有收到提交（真的没交）', hits.length === before, 'hits ' + before + ' → ' + hits.length);
}

// ---- [4] 批准：点头后才真的提交 ----
console.log('\n[4] 批准：放行后动作真的执行');
{
  const before = hits.length;
  const run = openRunLive();
  const ask = await waitForFrame(run, 'gui.approval_request');
  const approved = await post('/api/v1/channel/browser/gui-runs/' + ask.runId + '/approvals/' + ask.approvalId, { decision: 'approve' }, teacher.cookie);
  record('批准成功且记录决定人', approved.status === 200 && approved.body.approval.status === 'approved' && Boolean(approved.body.approval.decidedBy) && approved.body.approval.decidedBy !== 'system', approved.body?.approval?.decidedBy);
  const final = await run.done;
  record('报告状态 completed', final.last?.report?.status === 'completed', String(final.last?.report?.status));
  record('站点收到这一次提交（真的交了）', hits.length === before + 1, 'hits ' + before + ' → ' + hits.length);
  const steps = final.last?.report?.steps ?? [];
  record('步骤里能看到提交这一步是成功的', steps.some((s) => s.action === 'submit' && s.status === 'ok'), steps.map((s) => s.action + ':' + s.status).join(','));
}

// ---- [5] 超时：没人处理就自动拒绝 ----
console.log('\n[5] 超时：没人点头，按拒绝处理');
{
  delete process.env.SUPEREDU_MODEL_BASE_URL;
  process.env.SUPEREDU_MODEL_BASE_URL = 'http://127.0.0.1:' + modelServer.address().port;
  const before = hits.length;
  const fastRoot = mkdtempSync(join(tmpdir(), 'gui-appr-fast-'));
  process.env.SUPEREDU_GUI_APPROVAL_TIMEOUT_MS = '1200';
  const fastApp = createApp({ workspaceRoot: fastRoot, dataDir: join(fastRoot, '.data') });
  const fastServer = createServer((req, res) => { void fastApp.router.handle(req, res); });
  await new Promise((r) => fastServer.listen(0, '127.0.0.1', r));
  const fastBase = 'http://127.0.0.1:' + fastServer.address().port;
  const loginFast = await fetch(fastBase + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account: 'admin.ict', password: 'Admin@2026' }) });
  const adminCookie = String(loginFast.headers.get('set-cookie') ?? '').split(';')[0];
  await fetch(fastBase + '/api/v1/channel/browser/sites', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: adminCookie },
    body: JSON.stringify({ id: 'appr-fixture', label: '审批夹具', host: '127.0.0.1', port: siteServer.address().port, pathPrefix: '/', note: '测试' }),
  });
  const teacherFast = await fetch(fastBase + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account: 'zhang.teacher', password: 'Teach@2026' }) });
  const teacherCookie = String(teacherFast.headers.get('set-cookie') ?? '').split(';')[0];
  const res = await fetch(fastBase + '/api/v1/channel/browser/gui-runs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: teacherCookie },
    body: JSON.stringify({ url: siteUrl, goal: '填姓名班级并提交报名' }),
  });
  const body = await res.json();
  record('等待超时后按拒绝收尾（不擅自提交）', body.report?.status === 'denied', 'status=' + body.report?.status);
  record('超时这一轮也没有提交', hits.length === before, 'hits ' + before + ' → ' + hits.length);
  await new Promise((r) => fastServer.close(r));
  delete process.env.SUPEREDU_GUI_APPROVAL_TIMEOUT_MS;
  try { rmSync(fastRoot, { recursive: true, force: true }); } catch { /* 浏览器 profile 可能仍被占用 */ }
}

await new Promise((r) => server.close(r));
siteServer.close();
modelServer.close();
try { rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }

const failed = checks.filter((c) => !c.ok);
console.log('\n结果：' + (checks.length - failed.length) + '/' + checks.length + ' 项通过');
if (failed.length) {
  console.log('未通过：' + failed.map((c) => c.name).join('；'));
  process.exitCode = 1;
}