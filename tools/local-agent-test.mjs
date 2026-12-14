/**
 * 电脑控制真实通道自测：本机代理协议 + 服务端授权/下发 + 真实键鼠打到测试窗口。
 *
 * 断言口径：只看「测试窗口真的收到了什么」与「HTTP 真的返回了什么」，
 * 不听实现自述。真实输入前会核对前台窗口是测试窗口，否则不做任何注入（宁可不测，也不乱点）。
 *
 * 注意：本测试会短暂占用真实桌面（约 3 秒），**不要与其他测试并行执行**，
 * 也不要在有人正在用这台电脑打字时跑。
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLocalAgent } from '../services/local-agent/src/server.ts';
import { probeDesktop } from '../agent-runtime/src/tools/computer/desktop.ts';
import {
  authorizeAction, computerAgentStatus, fingerprintOf, runAuthorizedAction, stopComputerAgent,
} from '../services/api/src/channels/computer.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');
const TOKEN = randomBytes(18).toString('hex');
const TITLE = 'FXZ Input Target';

let pass = 0;
const fail = [];
const skip = [];
function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log('  ✓ ' + name + (detail ? '  — ' + detail : ''));
  } else {
    fail.push(name);
    console.log('  ✗ ' + name + (detail ? '  — ' + detail : ''));
  }
}

const dataDir = mkdtempSync(join(tmpdir(), 'fxz-agent-'));
const workspace = mkdtempSync(join(tmpdir(), 'fxz-ws-'));
const agent = createLocalAgent({ token: TOKEN, dataDir });
await new Promise((r) => agent.server.listen(0, '127.0.0.1', r));
const port = agent.server.address().port;
const url = 'http://127.0.0.1:' + port;
const env = { SUPEREDU_LOCAL_AGENT_URL: url, SUPEREDU_LOCAL_AGENT_TOKEN: TOKEN };

async function post(path, body = {}, token = TOKEN) {
  const res = await fetch(url + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { 'x-agent-token': token } : {}) },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { status: res.status, json };
}

function nonce() { return Math.random().toString(36).slice(2) + Date.now().toString(36); }
function fresh() { return { nonce: nonce(), expiresAt: Date.now() + 20_000 }; }

console.log('\n[1] 代理健康检查与鉴权');
const health = await (await fetch(url + '/health')).json();
check('健康检查可用且报告平台', health.ok === true && health.service === 'superedu-local-agent', 'platform=' + health.platform);
check('报告可用动作类型与禁止热键', Array.isArray(health.allowKinds) && health.allowKinds.includes('click') && health.blockedKeys.includes('alt+f4'));
const noToken = await post('/act', { ...fresh(), action: { kind: 'move', x: 10, y: 10 } }, '');
check('无 token 被拒（401）', noToken.status === 401 && noToken.json.error === 'unauthorized', 'status=' + noToken.status);
const badToken = await post('/act', { ...fresh(), action: { kind: 'move', x: 10, y: 10 } }, 'wrong-token');
check('错 token 被拒（401）', badToken.status === 401, 'status=' + badToken.status);

console.log('\n[2] 一次性 nonce 与参数校验（不执行真实输入）');
const noNonce = await post('/act', { action: { kind: 'move', x: 10, y: 10 } });
check('缺 nonce 被拒（逐次授权）', noNonce.status === 403 && noNonce.json.error === 'nonce_required', String(noNonce.json.message));
const expired = await post('/act', { nonce: nonce(), expiresAt: Date.now() - 1000, action: { kind: 'move', x: 10, y: 10 } });
check('过期 nonce 被拒', expired.status === 403 && expired.json.error === 'nonce_expired', String(expired.json.message));
const badKey = await post('/act', { ...fresh(), action: { kind: 'key', key: 'alt+f4' } });
check('系统热键永久拒绝', badKey.status === 400 && badKey.json.error === 'blocked_key', String(badKey.json.message));
const badCoord = await post('/act', { ...fresh(), action: { kind: 'click', x: -5, y: 10 } });
check('非法坐标被拒', badCoord.status === 400 && badCoord.json.error === 'bad_coord', String(badCoord.json.message));
const mismatch = await post('/act', { ...fresh(), expectTitle: '不可能存在的窗口标题', action: { kind: 'move', x: 10, y: 10 } });
check('预期窗口不符时中止（不做任何输入）', mismatch.status === 409 && mismatch.json.error === 'foreground_mismatch', String(mismatch.json.message).slice(0, 40));

console.log('\n[3] 停止开关（只读观察不受影响）');
await post('/stop');
const afterStop = await post('/act', { ...fresh(), action: { kind: 'move', x: 10, y: 10 } });
check('停止后拒绝输入（403 stopped）', afterStop.status === 403 && afterStop.json.error === 'stopped', String(afterStop.json.message));
const healthStopped = await (await fetch(url + '/health')).json();
check('健康检查如实反映停止状态', healthStopped.stopped === true);
await post('/resume');
const afterResume = await (await fetch(url + '/health')).json();
check('恢复后代理可用', afterResume.stopped === false);

console.log('\n[4] 一次性 nonce 用后即废');
const once = fresh();
const first = await post('/act', { ...once, action: { kind: 'move', x: 10, y: 10 } });
check('首次使用通过', first.status === 200 && first.json.ok === true, String(first.json.detail ?? '').slice(0, 50));
const replay = await post('/act', { ...once, action: { kind: 'move', x: 10, y: 10 } });
check('同一 nonce 重放被拒', replay.status === 403 && replay.json.error === 'nonce_reused', String(replay.json.message));

console.log('\n[5] 服务端通道：授权 → 指纹核对 → 下发执行');
const status = await computerAgentStatus(env);
check('通道状态 ready 且键鼠可用', status.state === 'ready' && status.input === true, status.message);
const missing = await computerAgentStatus({ SUPEREDU_LOCAL_AGENT_URL: 'http://127.0.0.1:1', SUPEREDU_LOCAL_AGENT_TOKEN: TOKEN });
check('代理不可达时如实报 agent_missing', missing.state === 'agent_missing' && /连不上/.test(missing.message), missing.state);
const noConfig = await computerAgentStatus({});
check('未配置 token 时说清是没配置', noConfig.state === 'agent_missing' && /未配置/.test(noConfig.message), noConfig.message.slice(0, 30));

const authorized = authorizeAction(workspace, 'u-teacher-001', { action: { kind: 'move', x: 12, y: 12 }, expectTitle: '' });
check('授权只登记不执行', authorized.ok === true && authorized.pending.usedAt === undefined, authorized.ok ? authorized.pending.id : authorized.message);
const wrongFp = await runAuthorizedAction(workspace, authorized.pending.id, 'deadbeef', env);
check('指纹不符拒绝执行（409 口径）', wrongFp.ok === false && wrongFp.code === 'fingerprint_mismatch', wrongFp.message);
const ran = await runAuthorizedAction(workspace, authorized.pending.id, authorized.pending.fingerprint, env);
check('带对指纹后真的执行', ran.ok === true && ran.code === 'ok', String(ran.message).slice(0, 60));
const reuse = await runAuthorizedAction(workspace, authorized.pending.id, authorized.pending.fingerprint, env);
check('同一授权不能执行第二次', reuse.ok === false && reuse.code === 'already_used', reuse.message);
const blockedAction = authorizeAction(workspace, 'u-teacher-001', { action: { kind: 'key', key: 'win' } });
check('越界动作在授权阶段就被拒', blockedAction.ok === false && blockedAction.code === 'blocked_key', blockedAction.message);
check('指纹随动作变化（改坐标就不认）', fingerprintOf({ kind: 'move', x: 1, y: 2 }, '') !== fingerprintOf({ kind: 'move', x: 1, y: 3 }, ''));

console.log('\n[6] 真实键鼠：打到测试窗口才算过');
const logPath = join(dataDir, 'target.log');
const fixture = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(repoRoot, 'tools', 'fixtures', 'input-target.ps1')], {
  windowsHide: false,
  stdio: 'ignore',
  env: { ...process.env, FXZ_TARGET_LOG: logPath },
});
function readLog() {
  try { return readFileSync(logPath, 'utf8').replace(/^\uFEFF/, ''); } catch { return ''; }
}
let ready = false;
for (let i = 0; i < 40; i += 1) {
  if (readLog().includes('READY')) { ready = true; break; }
  await new Promise((r) => setTimeout(r, 250));
}
check('测试窗口已就绪', ready, ready ? 'log=' + logPath : '窗口没起来');
if (ready) {
  const rect = (readLog().split('\n').find((l) => l.trim().startsWith('RECT')) ?? '').trim().split(/\s+/).slice(1).map(Number);
  const [left, top, width, height] = rect;
  const x = Math.round(left + width / 2);
  const y = Math.round(top + height / 2);
  let probe = probeDesktop();
  let focused = probe.available && probe.foreground.includes(TITLE);
  // 前台被别的窗口抢走时先把靶子拉回前台；拉不回来就跳过，绝不对着陌生窗口注入
  for (let i = 0; i < 8 && !focused; i += 1) {
    spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(repoRoot, 'tools', 'fixtures', 'focus-window.ps1')], {
      stdio: 'ignore',
      env: { ...process.env, FXZ_FOCUS_TITLE: TITLE },
    });
    await new Promise((r) => setTimeout(r, 300));
    probe = probeDesktop();
    focused = probe.available && probe.foreground.includes(TITLE);
  }
  if (!focused) {
    skip.push('真实键鼠注入（前台窗口不是测试窗口：' + probe.foreground + '）');
    console.log('  - 跳过真实键鼠断言：前台为「' + probe.foreground + '」，不做任何注入');
  } else {
    const clickAuth = authorizeAction(workspace, 'u-teacher-001', { action: { kind: 'click', x, y }, expectTitle: TITLE });
    const clickRun = await runAuthorizedAction(workspace, clickAuth.pending.id, clickAuth.pending.fingerprint, env);
    check('真实点击下发成功', clickRun.ok === true, String(clickRun.message).slice(0, 50));
    const typeAuth = authorizeAction(workspace, 'u-teacher-001', { action: { kind: 'type', text: '函数 ab1' }, expectTitle: TITLE });
    const typeRun = await runAuthorizedAction(workspace, typeAuth.pending.id, typeAuth.pending.fingerprint, env);
    check('真实键入下发成功', typeRun.ok === true, String(typeRun.message).slice(0, 50));
    await new Promise((r) => setTimeout(r, 600));
    const log = readLog();
    check('测试窗口真的收到了点击', /CLICK\s+\d+\s+\d+\s+Left/.test(log), (log.split('\n').find((l) => l.startsWith('CLICK')) ?? '无').trim());
    check('测试窗口真的收到了中文与英文键入', log.includes('KEY 20989 函') && log.includes('KEY 97 a'), '含「函」与 a');
    check('动作证据截图已落盘', evidenceFiles().length > 0, evidenceFiles().length + ' 张');
  }
}
fixture.kill();

console.log('\n[7] 停止开关经服务端下发');
const stopped = await stopComputerAgent(env);
check('服务端下发停止成功', stopped.ok === true && stopped.stopped === true, stopped.message);
const resumed = await post('/resume');
check('停止后由人工在代理侧恢复', resumed.status === 200 && resumed.json.stopped === false);

console.log('\n[8] HTTP 路由：未登录 401、逐次授权、指纹核对、学生不许驱动');
const apiPort = 8900 + Math.floor(Math.random() * 90);
const apiBase = 'http://127.0.0.1:' + apiPort + '/api/v1';
const apiProc = spawn('node', ['services/api/src/server.ts'], {
  stdio: 'ignore',
  env: {
    ...process.env,
    SUPEREDU_PORT: String(apiPort),
    SUPEREDU_WORKSPACE: join(workspace, 'api-ws'),
    SUPEREDU_LOCAL_AGENT_URL: url,
    SUPEREDU_LOCAL_AGENT_TOKEN: TOKEN,
  },
});
let apiUp = false;
for (let i = 0; i < 60 && !apiUp; i += 1) {
  await new Promise((r) => setTimeout(r, 300));
  try {
    apiUp = (await fetch(apiBase + '/health')).ok;
  } catch {
    apiUp = false;
  }
}
check('接口服务已就绪', apiUp, 'port=' + apiPort);
if (apiUp) {
  let cookie = '';
  async function api(path, init = {}) {
    const res = await fetch(apiBase + path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}), ...(init.headers ?? {}) },
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const text = await res.text();
    let body;
    try { body = JSON.parse(text); } catch { body = text; }
    return { status: res.status, body };
  }
  const anonymous = await api('/channel/computer/status');
  check('未登录看通道状态被拒（401）', anonymous.status === 401, 'status=' + anonymous.status);

  const login = await api('/auth/login', { method: 'POST', body: JSON.stringify({ account: 'zhang.teacher', password: 'Teach@2026' }) });
  check('教师登录成功', login.status === 200, 'status=' + login.status);
  const state = await api('/channel/computer/status');
  check('路由报告的通道状态为 ready', state.status === 200 && state.body?.state === 'ready', JSON.stringify(state.body?.state) + ' / ' + String(state.body?.message).slice(0, 60) + ' / url=' + String(state.body?.url));
  check('路由带回可用动作与禁止热键', Array.isArray(state.body?.allowKinds) && state.body.allowKinds.length > 0);

  const created = await api('/channel/computer/actions', { method: 'POST', body: JSON.stringify({ action: { kind: 'move', x: 30, y: 30 } }) });
  const actionId = created.body?.pending?.id;
  check('授权接口只登记不执行', created.status === 201 && Boolean(actionId), String(actionId));
  const badFingerprint = await api('/channel/computer/actions/' + actionId + '/run', { method: 'POST', body: JSON.stringify({ fingerprint: 'deadbeef' }) });
  check('指纹不符被拒（409）', badFingerprint.status === 409, 'status=' + badFingerprint.status);
  const ran = await api('/channel/computer/actions/' + actionId + '/run', { method: 'POST', body: JSON.stringify({ fingerprint: created.body?.pending?.fingerprint }) });
  check('带对指纹后经路由真的执行', ran.status === 200 && ran.body?.ok === true, String(ran.body?.message).slice(0, 40));
  const replay = await api('/channel/computer/actions/' + actionId + '/run', { method: 'POST', body: JSON.stringify({ fingerprint: created.body?.pending?.fingerprint }) });
  check('同一授权不能跑第二次（409）', replay.status === 409, 'status=' + replay.status);

  cookie = '';
  const studentLogin = await api('/auth/login', { method: 'POST', body: JSON.stringify({ account: 'lin.student', password: 'Study@2026' }) });
  const studentAuth = await api('/channel/computer/actions', { method: 'POST', body: JSON.stringify({ action: { kind: 'move', x: 40, y: 40 } }) });
  check('学生登录成功但无权驱动教师机（403）', studentLogin.status === 200 && studentAuth.status === 403, 'status=' + studentAuth.status);
}
apiProc.kill();

agent.server.close();
rmSync(dataDir, { recursive: true, force: true });
rmSync(workspace, { recursive: true, force: true });

function evidenceFiles() {
  const dir = join(dataDir, 'evidence');
  try {
    return readdirSync(dir).filter((f) => f.endsWith('.png'));
  } catch {
    return [];
  }
}

console.log('\n结果：通过 ' + pass + ' 项，失败 ' + fail.length + ' 项，跳过 ' + skip.length + ' 项' + (fail.length ? '（' + fail.join('、') + '）' : ''));
if (skip.length) console.log('跳过：' + skip.join('；'));
process.exit(fail.length ? 1 : 0);