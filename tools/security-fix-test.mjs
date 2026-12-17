/**
 * 安全收口回归（8 项后端缺陷修复的验收测试）：
 *  - SSRF：内网/保留地址登记赛事源被拒；登记源与采集接口限 teacher/org_admin；
 *  - 资料库：别人创建的条目 purge 被拒（403 not_owner），自己的可正常回收+永久删除；
 *  - HTML 附件出口带 CSP sandbox + nosniff；
 *  - 坏 JSON body 返回 400 而不是 500；CORS 预检放行 PATCH/DELETE；
 *  - 健康检查不回显工作区绝对路径，改报版本号。
 * 运行：node tools/security-fix-test.mjs（或 npm run test:security）
 */
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApp } from '../services/api/src/app.ts';
import { corsHeaders } from '../services/api/src/http/respond.ts';

const MODEL_STUB = resolve(process.cwd(), 'tools/fixtures/model-stub.cjs');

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

const root = mkdtempSync(join(tmpdir(), 'superedu-secfix-'));
const app = createApp({ dataDir: join(root, '.data'), workspaceRoot: root, env: { SUPEREDU_MODEL_MODULE: MODEL_STUB } });
// 与 services/api/src/server.ts 同款装配：OPTIONS 预检由外层应答
const server = createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders());
    res.end();
    return;
  }
  app.router.handle(req, res).catch(() => { /* 断言落在响应上 */ });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + '/api/v1';

const post = async (path, body, cookie, rawBody) => {
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: rawBody ?? JSON.stringify(body ?? {}),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, body: json, text, headers: res.headers };
};
const get = async (path, cookie) => {
  const res = await fetch(base + path, { headers: cookie ? { cookie } : {} });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, body: json, text, headers: res.headers };
};
const cookieOf = (res) => (res.headers.get('set-cookie') ?? '').split(';')[0];

// 两个教师账号 + 学生：登记源是管理动作，学生/游客必须被挡
const t1Reg = await post('/auth/register', { account: 'secfix.t1', password: '{{SECRET_ayxh1x8j}}', name: '安全甲', role: 'teacher' });
const t1 = cookieOf(t1Reg);
const t2Reg = await post('/auth/register', { account: 'secfix.t2', password: '{{SECRET_m3vkp7wq}}', name: '安全乙', role: 'teacher' });
const t2 = cookieOf(t2Reg);
const stu = await post('/auth/login', { account: 'lin.student', password: 'Study@2026' });
const studentCookie = stu.status === 200 ? cookieOf(stu) : null;
const guestRes = await fetch(base + '/auth/guest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'student' }) });
const guestCookie = cookieOf(guestRes);

console.log('\n[1] SSRF：内网/保留地址登记被拒');
const loopback = await post('/competition/sources', { name: '环回测试源', kind: 'http', url: 'http://127.0.0.1/x' }, t1);
ok('登记 127.0.0.1 源被拒（400）', loopback.status === 400, 'status=' + loopback.status);
const metadata = await post('/competition/sources', { name: '云元数据源', kind: 'http', url: 'http://169.254.169.254/latest/meta-data' }, t1);
ok('登记 169.254.169.254（云元数据）源被拒（400）', metadata.status === 400, 'status=' + metadata.status);
const publicOk = await post('/competition/sources', { name: '公网样例源', kind: 'http', url: 'http://8.8.8.8/' }, t1);
ok('公网地址登记仍可用（未收紧过头）', publicOk.status === 201, 'status=' + publicOk.status + ' ' + String(publicOk.body?.error ?? ''));

console.log('\n[2] 角色：游客/学生登记源与采集被拒');
const stuSrc = await post('/competition/sources', { name: '学生源', kind: 'local', text: '学生尝试登记信息源，正文足够二十个字以上才合规。' }, studentCookie);
ok('学生登记源被拒（403）', stuSrc.status === 403, 'status=' + stuSrc.status);
const stuCollect = await post('/competition/collect', {}, studentCookie);
ok('学生触发采集被拒（403）', stuCollect.status === 403, 'status=' + stuCollect.status);
const guestSrc = await post('/competition/sources', { name: '游客源', kind: 'local', text: '游客尝试登记信息源，正文也够长，但角色不对。' }, guestCookie);
ok('游客登记源被拒（403）', guestSrc.status === 403, 'status=' + guestSrc.status);

console.log('\n[3] 资料库归属：别人的条目不能 purge');
const mine = await post('/library/docs', { name: '安全自测.md', kind: 'doc' }, t1);
ok('教师 A 新建条目成功', mine.status === 201 && Boolean(mine.body?.item?.id), 'status=' + mine.status);
const mineId = mine.body?.item?.id;
const trashed = await post('/library/trash', { id: mineId }, t1);
ok('本人条目可移入回收站', trashed.status === 200, 'status=' + trashed.status);
const othersPurge = await post('/library/purge', { id: mineId }, t2);
ok('教师 B 永久删除他人条目被拒（403 not_owner）', othersPurge.status === 403 && othersPurge.body?.error === 'not_owner', 'status=' + othersPurge.status + ' ' + String(othersPurge.body?.error ?? ''));
const minePurge = await post('/library/purge', { id: mineId }, t1);
ok('本人回收站条目可永久删除（未收紧过头）', minePurge.status === 200, 'status=' + minePurge.status);

console.log('\n[4] HTML 附件出口：CSP sandbox + nosniff');
const htmlUp = await post('/competition/files', { name: '赛程页.html', text: '<html><body><script>fetch("/api/v1/auth/me")</script></body></html>' }, t1);
ok('HTML 文件可保存', htmlUp.status === 201, 'status=' + htmlUp.status);
const htmlRaw = await get('/competition/files/' + encodeURIComponent('赛程页.html') + '/raw', t1);
ok('HTML 原始响应带 CSP sandbox', /sandbox/.test(String(htmlRaw.headers.get('content-security-policy') ?? '')), String(htmlRaw.headers.get('content-security-policy') ?? 'none'));
ok('HTML 原始响应带 nosniff', htmlRaw.headers.get('x-content-type-options') === 'nosniff', String(htmlRaw.headers.get('x-content-type-options') ?? 'none'));

console.log('\n[5] 坏 JSON body：400 而不是 500');
const badJson = await post('/competition/sources', null, t1, '{not valid json');
ok('坏 JSON 请求体返回 400', badJson.status === 400, 'status=' + badJson.status + ' ' + String(badJson.body?.error ?? ''));
ok('400 响应体是结构化错误而不是内部堆栈', badJson.body?.error === 'bad_request' || badJson.body?.error === 'invalid_json', JSON.stringify(badJson.body ?? {}));

console.log('\n[6] CORS 预检：放行 PATCH/DELETE');
const preflight = await fetch(base + '/competition/sources', { method: 'OPTIONS' });
const allowMethods = String(preflight.headers.get('access-control-allow-methods') ?? '');
ok('预检 204', preflight.status === 204, 'status=' + preflight.status);
ok('预检方法含 PATCH 与 DELETE', allowMethods.includes('PATCH') && allowMethods.includes('DELETE'), allowMethods);

console.log('\n[7] 健康检查：不回显工作区绝对路径');
const health = await get('/health');
ok('健康检查 200', health.status === 200, 'status=' + health.status);
ok('健康检查不回显工作区路径字段', !('workspace' in (health.body ?? {})) && !health.text.includes(root), health.text.slice(0, 120));
ok('健康检查报版本号', typeof health.body?.version === 'string' && health.body.version.length > 0, String(health.body?.version ?? 'none'));

await new Promise((r) => server.close(r));
rmSync(root, { recursive: true, force: true });
console.log('\n结果：' + pass + '/' + (pass + fail) + ' 项通过');
if (fail > 0) process.exit(1);
