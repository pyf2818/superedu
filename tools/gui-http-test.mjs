/**
 * GUI 模式的接口级验证：走真实 HTTP 路由 + 真实浏览器 + 真实模型协议。
 *
 * 为什么值得单独写：单元测试能证明「循环逻辑对」，但证明不了「路由接线对、模型协议通、页面真被点」。
 * 这里用一个假的 OpenAI 兼容模型服务（按动作空间吐 JSON），模型走的是生产那条 openai-compat 代码路径，
 * 夹具站点把点击回报到服务端（/hit），所以「真的点了」有服务端证据，不是报告自述。
 */
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../services/api/src/app.ts';

const checks = [];
function record(name, ok, detail = '') {
  checks.push({ name, ok });
  console.log('  ' + (ok ? '\u2713' : '\u2717') + ' ' + name + (detail ? '  — ' + detail : ''));
}

function json(server, path, init = {}) {
  return fetch('http://127.0.0.1:' + server.address().port + path, init).then(async (res) => ({
    status: res.status,
    body: await res.json().catch(() => null),
    cookie: (res.headers.get('set-cookie') ?? '').split(';')[0],
  }));
}

// ---- 夹具站点：点击后回报到服务端，作为「真点击」的证据 ----
const hits = [];
const fixtureSite = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (url.pathname === '/done') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<html><body><h1>已完成</h1></body></html>');
    return;
  }
  if (url.pathname === '/hit') {
    hits.push(url.search);
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end([
    '<html><body>',
    '<input id="name" placeholder="姓名">',
    '<input id="cls" placeholder="班级">',
    '<button id="save">成绩单打印</button>',
    '<script>document.getElementById("save").addEventListener("click", () => {',
    '  fetch("/hit?name=" + encodeURIComponent(document.getElementById("name").value)',
    '    + "&cls=" + encodeURIComponent(document.getElementById("cls").value));',
    '  document.title = "done";',
    '  document.getElementById("save").remove();',
    '});</script>',
    '</body></html>',
  ].join(''));
});

// ---- 假模型：按动作空间吐 JSON（走生产 openai-compat 的 SSE 协议） ----
const modelLog = [];
const mockModel = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const body = JSON.parse(raw || '{}');
    const user = [...(body.messages ?? [])].reverse().find((m) => m.role === 'user')?.content ?? '';
    // 只在快照行（以 [gN-eM] 开头）里找，避免命中「目标：…」这类说明文字
    const lineOf = (kw) => String(user).split('\n').find((l) => /^\[g\d+-e\d+\]/.test(l.trim()) && l.includes(kw));
    const uidOf = (line) => (line ? /\[(g\d+-e\d+)\]/.exec(line)?.[1] : undefined);
    // 未填的输入框：快照行里没有 = "值" 就是空的
    const blankUid = (kw) => {
      const line = lineOf(kw);
      return line && !/=\s*"[^"]+"/.test(line) ? uidOf(line) : undefined;
    };
    let action = { name: 'finish', reason: '没有可做的了' };
    const nameUid = blankUid('姓名');
    const clsUid = blankUid('班级');
    const btnUid = uidOf(lineOf('成绩单打印'));
    // 只给语义目标，不给句柄：这样跑通就说明「按文案定位」这条链路在接口层也是通的
    if (nameUid) action = { name: 'type', target: '姓名', text: '小林' };
    else if (clsUid) action = { name: 'type', target: '班级', text: '软件2301' };
    else if (btnUid) action = { name: 'click', target: '成绩单打印' };
    modelLog.push(action.name);
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' });
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: JSON.stringify(action) } }] }) + '\n\n');
    res.write('data: [DONE]\n\n');
    res.end();
  });
});

await new Promise((r) => fixtureSite.listen(0, '127.0.0.1', r));
await new Promise((r) => mockModel.listen(0, '127.0.0.1', r));
const siteUrl = 'http://127.0.0.1:' + fixtureSite.address().port + '/enroll';

const root = mkdtempSync(join(tmpdir(), 'gui-http-'));
const workspace = join(root, 'ws');
mkdirSync(workspace, { recursive: true });

// 路由按生产口径从进程环境读取模型配置（部署时就是环境变量），所以这里设在 process.env 上
process.env.SUPEREDU_MODEL_BASE_URL = 'http://127.0.0.1:' + mockModel.address().port;
process.env.SUPEREDU_MODEL_NAME = 'mock-gui';
process.env.SUPEREDU_MODEL_KIND = 'local';
const app = createApp({
  dataDir: join(root, 'data'),
  workspaceRoot: workspace,
  env: {
    SUPEREDU_MODEL_BASE_URL: 'http://127.0.0.1:' + mockModel.address().port,
    SUPEREDU_MODEL_NAME: 'mock-gui',
    SUPEREDU_MODEL_KIND: 'local',
  },
});
const api = createServer((req, res) => {
  app.router.handle(req, res).catch(() => res.writeHead(500).end('boom'));
});
await new Promise((r) => api.listen(0, '127.0.0.1', r));

console.log('\n[1] 前置：登录与站点白名单');
const admin = await json(api, '/api/v1/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ account: 'admin.ict', password: 'Admin@2026' }),
});
record('管理员登录成功', admin.status === 200 && Boolean(admin.cookie), 'status=' + admin.status);

const added = await json(api, '/api/v1/channel/browser/sites', {
  method: 'POST', headers: { 'Content-Type': 'application/json', cookie: admin.cookie },
  body: JSON.stringify({ id: 'gui-fixture', label: 'GUI 夹具站点', host: '127.0.0.1', port: String(fixtureSite.address().port), pathPrefix: '/' }),
});
record('夹具站点进入白名单（管理员授权）', added.status === 201, 'status=' + added.status);

const teacher = await json(api, '/api/v1/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ account: 'zhang.teacher', password: 'Teach@2026' }),
});
const student = await json(api, '/api/v1/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ account: 'lin.student', password: 'Study@2026' }),
});
record('教师与学生登录成功', teacher.status === 200 && student.status === 200);

console.log('\n[2] GUI 模式：模型逐步决策，页面真的被改');
const denied = await json(api, '/api/v1/channel/browser/gui-runs', {
  method: 'POST', headers: { 'Content-Type': 'application/json', cookie: student.cookie },
  body: JSON.stringify({ url: siteUrl, goal: '填入姓名与班级并点提交' }),
});
record('学生角色不能发起 GUI 执行（403）', denied.status === 403, 'status=' + denied.status);

const run = await json(api, '/api/v1/channel/browser/gui-runs', {
  method: 'POST', headers: { 'Content-Type': 'application/json', cookie: teacher.cookie },
  body: JSON.stringify({ url: siteUrl, goal: '填入姓名与班级并点提交' }),
});
const report = run.body?.report;
record('GUI 执行返回 200 且状态为完成', run.status === 200 && report?.status === 'completed', 'status=' + report?.status);
record('报告里每步都有动作与结果摘要', (report?.steps ?? []).length >= 3 && report.steps.every((s) => s.action && s.detail), (report?.steps ?? []).map((s) => s.action + ':' + s.status).join(','));
record('模型确实被逐轮调用（不是一次就收尾）', modelLog.slice(0, 3).join(',') === 'type,type,click', modelLog.join(','));
record('夹具站点收到点击回报（服务端证据，不是自述）', hits.length >= 1 && hits[0].includes('%E5%B0%8F%E6%9E%97'), JSON.stringify(hits[0] ?? ''));
record('键入的姓名真的进了页面（回报里带班级）', String(hits[0] ?? '').includes('%E8%BD%AF%E4%BB%B62301'), String(hits[0] ?? ''));
record('截图证据落盘且哈希为 64 位', Boolean(report?.screenshot) && /^[0-9a-f]{64}$/.test(report?.screenshot?.sha256 ?? ''), JSON.stringify(report?.screenshot ?? null));
record('运行记录已存档', existsSync(join(workspace, '.channel', 'gui-runs', String(report?.runId) + '.json')), String(report?.runId));
record('报告口径不夸大（说明是逐步决策达成）', /模型逐步决策至目标达成/.test(String(report?.note ?? '')), String(report?.note ?? '').slice(0, 40));

const auditDir = join(root, 'data');
let auditHit = false;
try {
  const files = ['audit.jsonl', 'audit.json'];
  for (const f of files) {
    const p = join(auditDir, f);
    if (existsSync(p) && readFileSync(p, 'utf8').includes('channel.browser.gui')) auditHit = true;
  }
} catch {
  auditHit = false;
}
record('治理审计登记了 GUI 执行', auditHit);


console.log('\n[2.1] 流式：每个动作即时推送（?stream=1）');
const base = 'http://127.0.0.1:' + api.address().port;
const sseRes = await fetch(base + '/api/v1/channel/browser/gui-runs?stream=1', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie: teacher.cookie },
  body: JSON.stringify({ url: siteUrl, goal: '填入姓名与班级并点提交' }),
});
const sseText = await sseRes.text();
const frames = sseText
  .split('\n\n')
  .filter((block) => block.includes("data: "))
  .map((block) => block.split("\n").filter((l) => l.startsWith("data: ")).map((l) => l.slice(6)).join(""))
  .filter(Boolean)
  .map((text) => JSON.parse(text));
record('流式响应是 text/event-stream', String(sseRes.headers.get('content-type') ?? '').includes('text/event-stream'), sseRes.headers.get('content-type') ?? '');
record('第一帧是 gui.start（带模型与目标网址）', frames[0]?.type === 'gui.start' && Boolean(frames[0]?.model) && Boolean(frames[0]?.url), frames[0]?.type ?? '');
const stepFrames = frames.filter((f) => f.type === 'gui.step');
record('动作逐个推送（3 帧，顺序 type/type/click）', stepFrames.length === 3 && stepFrames.map((f) => f.action.name).join(',') === 'type,type,click', stepFrames.map((f) => f.action.name + ':' + f.status).join(','));
record('每帧带摘要文本（前端可直接显示）', stepFrames.every((f) => typeof f.digest === 'string' && f.digest.length > 0), String(stepFrames[0]?.digest ?? ''));
const last = frames[frames.length - 1];
record('最后一帧是 gui.result 且报告 completed', last?.type === 'gui.result' && last?.ok === true && last?.report?.status === 'completed', last?.type + '/' + last?.report?.status);
record('流式这一轮也真的点了（站点累计两次回报）', hits.length >= 2, 'hits=' + hits.length);
const streamDenied = await fetch(base + '/api/v1/channel/browser/gui-runs?stream=1', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie: teacher.cookie },
  body: JSON.stringify({ url: 'http://example.com/x', goal: 'x' }),
});
record('失败在 SSE 头之前就返回真实状态码（403 JSON）', streamDenied.status === 403 && (await streamDenied.json()).error === 'site_not_allowed', 'status=' + streamDenied.status);
console.log('\n[3] 边界：离线脚本模型不能当 GUI 决策者');
delete process.env.SUPEREDU_MODEL_BASE_URL;
delete process.env.SUPEREDU_MODEL_NAME;
delete process.env.SUPEREDU_MODEL_KIND;
const bareRoot = mkdtempSync(join(tmpdir(), 'gui-bare-'));
const bare = createApp({ dataDir: join(bareRoot, 'data'), workspaceRoot: join(bareRoot, 'ws'), env: {} });
const bareApi = createServer((req, res) => {
  bare.router.handle(req, res).catch(() => res.writeHead(500).end('boom'));
});
await new Promise((r) => bareApi.listen(0, '127.0.0.1', r));
const bareAdmin = await json(bareApi, '/api/v1/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ account: 'admin.ict', password: 'Admin@2026' }),
});
await json(bareApi, '/api/v1/channel/browser/sites', {
  method: 'POST', headers: { 'Content-Type': 'application/json', cookie: bareAdmin.cookie },
  body: JSON.stringify({ id: 'gui-fixture', label: 'GUI 夹具站点', host: '127.0.0.1', port: String(fixtureSite.address().port), pathPrefix: '/' }),
});
const bareTeacher = await json(bareApi, '/api/v1/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ account: 'zhang.teacher', password: 'Teach@2026' }),
});
const bareRun = await json(bareApi, '/api/v1/channel/browser/gui-runs', {
  method: 'POST', headers: { 'Content-Type': 'application/json', cookie: bareTeacher.cookie },
  body: JSON.stringify({ url: siteUrl, goal: '随便跑一下' }),
});
record('无模型时返回 409 gui_model_required（不假装跑通）', bareRun.status === 409 && bareRun.body?.error === 'gui_model_required', 'status=' + bareRun.status + ' / ' + bareRun.body?.error);

const outside = await json(api, '/api/v1/channel/browser/gui-runs', {
  method: 'POST', headers: { 'Content-Type': 'application/json', cookie: teacher.cookie },
  body: JSON.stringify({ url: 'http://example.com/enroll', goal: 'x' }),
});
record('白名单外站点被拒（site_not_allowed）', outside.status === 403 && outside.body?.error === 'site_not_allowed', 'status=' + outside.status);

api.close();
bareApi.close();
fixtureSite.close();
mockModel.close();
// 浏览器可能仍持有 profile 目录句柄（Windows 上删不掉属正常），失败不影响结论
try { rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }
try { rmSync(bareRoot, { recursive: true, force: true }); } catch { /* ignore */ }

const failed = checks.filter((c) => !c.ok);
console.log('\n结果：' + (checks.length - failed.length) + '/' + checks.length + ' 项通过');
if (failed.length) {
  for (const f of failed) console.log('  未通过：' + f.name);
  process.exit(1);
}