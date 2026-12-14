/**
 * 登录 / 注册 / 游客试用验证：规则校验、账号落库、注册即登录、游客可写但不入库。
 *
 * 为什么单独成一个脚本：这三条最容易「界面看起来对、服务端其实没拦住」。
 * 特别是游客——它必须能写（否则演示没意义），又必须写不进正式库，所以断言都落在
 * 「文件真的在试用沙箱里、正式库里一条都没有」这种可核对的证据上。
 */
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const MODEL_STUB = resolve(process.cwd(), 'tools/fixtures/model-stub.cjs');

import { validateRegistration, orgForRole, registerEnabled } from '../services/api/src/auth/register.ts';
import { createAuthService } from '../services/api/src/auth/service.ts';
import { createAuthStore } from '../services/api/src/auth/store.ts';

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

console.log('\n[1] 注册规则');
const good = validateRegistration({ account: 'wang.teacher2', password: 'Teach2026x', name: '王老师', role: 'teacher' });
ok('合法输入通过', good.ok === true, JSON.stringify(good));
ok('账号统一小写', good.ok && good.account === 'wang.teacher2');
ok('账号太短被拒', validateRegistration({ account: 'ab', password: 'Teach2026x', name: '王', role: 'teacher' }).error === 'bad_account');
const upper = validateRegistration({ account: 'Wang.Teacher', password: 'Teach2026x', name: '王老师', role: 'teacher' });
ok('大写账号被归一成小写而不是报错', upper.ok === true && upper.account === 'wang.teacher', JSON.stringify(upper));
ok('账号含非法字符被拒', validateRegistration({ account: 'wang/teacher', password: 'Teach2026x', name: '王老师', role: 'teacher' }).error === 'bad_account');
ok('口令太短被拒', validateRegistration({ account: 'wang.t1', password: 'abc123', name: '王老师', role: 'teacher' }).error === 'bad_password');
ok('纯字母口令被拒', validateRegistration({ account: 'wang.t1', password: 'abcdefgh', name: '王老师', role: 'teacher' }).error === 'weak_password');
ok('口令等于账号被拒', validateRegistration({ account: 'wang.t1x', password: 'wang.t1x', name: '王老师', role: 'teacher' }).error === 'weak_password');
ok('姓名太短被拒', validateRegistration({ account: 'wang.t1', password: 'abc12345', name: '王', role: 'teacher' }).error === 'bad_name');
ok('自助注册不能选管理员', validateRegistration({ account: 'wang.t1', password: 'abc12345', name: '王老师', role: 'org_admin' }).error === 'bad_role');
ok('学生角色可用', validateRegistration({ account: 'stu.t1', password: 'study2026', name: '小李', role: 'student' }).ok === true);
ok('教师与学生归属文案不同', orgForRole('teacher').orgName !== orgForRole('student').orgName);
ok('未配置时注册默认开放', registerEnabled({}) === true);
ok('SUPEREDU_AUTH_REGISTER=off 关闭注册', registerEnabled({ SUPEREDU_AUTH_REGISTER: 'off' }) === false);

console.log('\n[2] 账号落库与登录');
const dir = mkdtempSync(join(tmpdir(), 'auth-test-'));
const store = createAuthStore(join(dir, 'auth.json'));
const auth = createAuthService(store);
const created = auth.createAccount({
  account: 'wang.teacher2', password: 'Teach2026x', name: '王老师',
  role: 'teacher', orgId: 'ou-college-01', orgName: '信息工程学院 · 教师（自助注册）', userAgent: 'auth-test',
});
ok('注册返回身份并直接给会话', created.ok === true && Boolean(created.token), JSON.stringify(created));
ok('注册后账号可正常登录', auth.login({ account: 'wang.teacher2', password: 'Teach2026x' }).ok === true);
ok('大小写不同的同名注册被拒', auth.createAccount({
  account: 'WANG.teacher2', password: 'Teach2026x', name: '重复', role: 'teacher', orgId: 'x', orgName: 'x',
}).reason === 'account_taken');
ok('注册账号写进用户目录', store.state.users.some((u) => u.account === 'wang.teacher2'));
ok('种子账号仍然可用', auth.login({ account: 'zhang.teacher', password: 'Teach@2026' }).ok === true);

console.log('\n[3] 游客会话');
const sessionsBefore = store.state.sessions.length;
const guest = auth.guestLogin({ role: 'teacher', userAgent: 'auth-test' });
ok('游客签发成功且带试用标识', guest.ok === true && guest.identity.guest === true && Boolean(guest.identity.trialId), JSON.stringify(guest));
ok('游客不是只读账号（可写，但写入走沙箱）', guest.ok && guest.identity.readOnly === false);
const guestResolved = guest.ok ? auth.resolve(guest.token) : null;
ok('游客票据可解析成同一身份', Boolean(guestResolved) && guestResolved.identity.trialId === guest.identity.trialId);
ok('游客不写进用户目录', !store.state.users.some((u) => u.account === guest.identity.account));
ok('游客会话不写进会话表', store.state.sessions.length === sessionsBefore, 'sessions=' + store.state.sessions.length);
const guestOut = auth.logout(guest.ok ? guest.token : '');
ok('游客登出返回 trialId 供清理沙箱', guestOut.revoked === true && guestOut.trialId === guest.identity.trialId, JSON.stringify(guestOut));
ok('游客票据登出后立即失效', auth.resolve(guest.ok ? guest.token : '') === null);
rmSync(dir, { recursive: true, force: true });

console.log('\n[4] 路由层端到端（真 http 服务）');
const { createApp } = await import('../services/api/src/app.ts');
const root = mkdtempSync(join(tmpdir(), 'auth-app-'));
const app = createApp({ dataDir: join(root, 'data'), workspaceRoot: root, env: { SUPEREDU_MODEL_MODULE: MODEL_STUB } });
const server = createServer((req, res) => {
  app.router.handle(req, res).catch(() => res.writeHead(500).end('boom'));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const api = 'http://127.0.0.1:' + server.address().port + '/api/v1';
const post = (path, body, cookie) =>
  fetch(api + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body ?? {}),
  });
const get = (path, cookie) => fetch(api + path, { headers: cookie ? { cookie } : {} });
const cookieOf = (res) => (res.headers.get('set-cookie') ?? '').split(';')[0];
/** 等任务收口：任务还在写日志时立刻删目录会被重建，必须先把任务跑完再验「登出即销毁」 */
async function waitTask(taskId, cookie, timeoutMs = 20000) {
  const started = Date.now();
  let status = 'unknown';
  while (Date.now() - started < timeoutMs) {
    const res = await get('/tasks/' + taskId, cookie);
    if (res.status === 200) {
      status = (await res.json()).status;
      if (status === 'completed' || status === 'failed' || status === 'cancelled') return status;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return status;
}

const policy = await (await get('/auth/policy')).json();
ok('策略接口公开可读', policy.registerOpen === true && policy.guestAvailable === true, JSON.stringify(policy));

const regRes = await post('/auth/register', { account: 'liu.teacher', password: 'Teach2026x', name: '刘老师', role: 'teacher' });
const regBody = await regRes.json();
const regCookie = cookieOf(regRes);
ok('注册成功 201 并下发会话', regRes.status === 201 && Boolean(regCookie) && regBody.user?.account === 'liu.teacher', JSON.stringify(regBody));
const regMe = await (await get('/auth/me', regCookie)).json();
ok('注册后可直接访问 /auth/me', regMe.user?.role === 'teacher' && regMe.user?.name === '刘老师', JSON.stringify(regMe));

const dupRes = await post('/auth/register', { account: 'liu.teacher', password: 'Teach2026x', name: '刘老师', role: 'teacher' });
ok('重复账号注册 409', dupRes.status === 409 && (await dupRes.json()).error === 'account_taken');
const adminRes = await post('/auth/register', { account: 'hacker.admin', password: 'Teach2026x', name: '潜入者', role: 'org_admin' });
ok('注册管理员角色被拒 400', adminRes.status === 400 && (await adminRes.json()).error === 'bad_role');

const guestRes = await post('/auth/guest', { role: 'teacher' });
const guestBody = await guestRes.json();
const guestCookie = cookieOf(guestRes);
ok('游客入口 201 且标记 trial', guestRes.status === 201 && guestBody.trial === true && guestBody.user?.guest === true, JSON.stringify(guestBody));
const guestBadRole = await post('/auth/guest', { role: 'org_admin' });
ok('游客入口拒绝管理端身份（400 bad_role）', guestBadRole.status === 400 && (await guestBadRole.json()).error === 'bad_role');
const guestStudent = await post('/auth/guest', { role: 'student' });
const guestStudentBody = await guestStudent.json();
ok('游客可选学生身份', guestStudent.status === 201 && guestStudentBody.user?.role === 'student', JSON.stringify(guestStudentBody));

const guestMe = await (await get('/auth/me', guestCookie)).json();
ok('游客会话可用于业务请求', guestMe.user?.guest === true && Boolean(guestMe.user?.trialId));

const guestTask = await post('/tasks', { prompt: '帮我备一节课：数据库基本概念', platform: 'teaching' }, guestCookie);
const guestTaskBody = await guestTask.json();
ok('游客可以提交 Agent 任务（可写）', guestTask.status === 202 && Boolean(guestTaskBody.taskId), JSON.stringify(guestTaskBody));

const guestPractice = await post('/practice/attempts', { questionId: 'q-1', choice: 'A' }, guestCookie);
const guestPracticeBody = await guestPractice.json();
ok('游客写题库被拒 409 guest_trial', guestPractice.status === 409 && guestPracticeBody.error === 'guest_trial', JSON.stringify(guestPracticeBody));

const guestPlaza = await post('/plaza/posts', { title: '游客发布', body: '不该落库' }, guestCookie);
ok('游客写广场被拒 409', guestPlaza.status === 409 && (await guestPlaza.json()).error === 'guest_trial');

const guestUpload = await post('/inputs/files', { name: 'guest-only.csv', text: '姓名,分数\n张三,90\n' }, guestCookie);
ok('游客上传表格成功（写沙箱）', guestUpload.status === 201, 'status=' + guestUpload.status);

const trialId = guestMe.user?.trialId ?? '';
const trialRoot = join(root, '.trial', trialId);
ok('试用沙箱目录已建立', existsSync(trialRoot), trialRoot);
const trialUploads = existsSync(join(trialRoot, 'uploads')) ? readdirSync(join(trialRoot, 'uploads')) : [];
ok('上传文件落在试用沙箱', trialUploads.includes('guest-only.csv'), trialUploads.join(','));
const mainUploads = existsSync(join(root, 'uploads')) ? readdirSync(join(root, 'uploads')) : [];
ok('正式工作区没有被游客写入', !mainUploads.includes('guest-only.csv'), mainUploads.join(','));

const teacherCookie = (await post('/auth/login', { account: 'liu.teacher', password: 'Teach2026x' })).headers.get('set-cookie').split(';')[0];
const teacherArtifacts = await (await get('/artifacts', teacherCookie)).json();
const guestArtifacts = await (await get('/artifacts', guestCookie)).json();
ok('正式账号看不到游客沙箱里的产物', !(teacherArtifacts.items ?? []).some((i) => i.name.includes('courseware')), JSON.stringify(teacherArtifacts.items ?? []));
ok('游客产物列表来自自己的沙箱', Array.isArray(guestArtifacts.items));

// 任务收尾后再验登出清理：这是「数据不入库」最容易露馅的时序
const drained = await waitTask(guestTaskBody.taskId, guestCookie);
ok('游客任务在试用沙箱内跑完', drained === 'completed' || drained === 'failed', 'status=' + drained);
const guestArtifactsAfter = await (await get('/artifacts', guestCookie)).json();
ok('游客任务产物落在自己的沙箱', drained !== 'completed' || (guestArtifactsAfter.items ?? []).length > 0,
  'status=' + drained + ' items=' + (guestArtifactsAfter.items ?? []).length);

const readOnlyLogin = await post('/auth/login', { account: 'guest.demo', password: 'Guest@2026' });
const readOnlyCookie = cookieOf(readOnlyLogin);
const readOnlyWrite = await post('/tasks', { prompt: '只读账号尝试写', platform: 'teaching' }, readOnlyCookie);
ok('种子只读账号仍被全站拒写（403 read_only_account）',
  readOnlyWrite.status === 403 && (await readOnlyWrite.json()).error === 'read_only_account');

const guestLogout = await post('/auth/logout', {}, guestCookie);
const guestLogoutBody = await guestLogout.json();
ok('游客登出返回 trialCleared', guestLogout.status === 200 && guestLogoutBody.trialCleared === true, JSON.stringify(guestLogoutBody));
ok('登出后试用沙箱被删除', !existsSync(trialRoot), trialRoot);
const guestAfterLogout = await get('/auth/me', guestCookie);
ok('登出后游客票据立即失效（401）', guestAfterLogout.status === 401);

server.close();
rmSync(root, { recursive: true, force: true });

console.log('\n[5] 关闭注册的装配');
const closed = mkdtempSync(join(tmpdir(), 'auth-closed-'));
const closedApp = createApp({ dataDir: join(closed, 'data'), workspaceRoot: closed, env: { SUPEREDU_AUTH_REGISTER: 'off', SUPEREDU_MODEL_MODULE: MODEL_STUB } });
const closedServer = createServer((req, res) => {
  closedApp.router.handle(req, res).catch(() => res.writeHead(500).end('boom'));
});
await new Promise((resolve) => closedServer.listen(0, '127.0.0.1', resolve));
const closedApi = 'http://127.0.0.1:' + closedServer.address().port + '/api/v1';
const closedRes = await fetch(closedApi + '/auth/register', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ account: 'nobody.new', password: 'Teach2026x', name: '无名', role: 'teacher' }),
});
ok('SUPEREDU_AUTH_REGISTER=off 时注册 403', closedRes.status === 403 && (await closedRes.json()).error === 'register_closed');
const closedPolicy = await (await fetch(closedApi + '/auth/policy')).json();
ok('策略接口如实反映注册已关闭', closedPolicy.registerOpen === false);
closedServer.close();
rmSync(closed, { recursive: true, force: true });

console.log('\n结果：' + pass + ' 项通过，' + fail + ' 项失败');
process.exit(fail === 0 ? 0 : 1);