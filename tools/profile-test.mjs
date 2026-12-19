import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApp } from '../services/api/src/app.ts';
import { defaultAgentSoul as defaultSoul } from '../packages/sdk/src/agent-minds.ts';

const root = mkdtempSync(join(tmpdir(), 'superedu-mind-api-'));
const app = createApp({ workspaceRoot: root, dataDir: join(root, 'data'), env: { SUPEREDU_MODEL_MODULE: resolve('tools/fixtures/model-stub.cjs') } });
const server = createServer((req, res) => { void app.router.handle(req, res); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + '/api/v1';
const call = async (path, method = 'GET', body, cookie) => {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json(), cookie: (res.headers.get('set-cookie') ?? '').split(';')[0] };
};
try {
  const reg = await call('/auth/register', 'POST', { account: 'profile.teacher', password: 'Profile123', name: '画像教师', role: 'teacher', profile: { courses: 'Vue 开发', interests: '项目教学' } });
  assert.equal(reg.status, 201);
  let prefs = (await call('/settings/prefs', 'GET', undefined, reg.cookie)).body.prefs;
  assert.equal(prefs.profile.courses, 'Vue 开发');
  const uid = reg.body.user.userId;
  assert.match(app.runtime.memoryHub.compose(uid, '课程', root, 'teaching'), /Vue 开发/);
  prefs = (await call('/settings/prefs', 'POST', { patch: { profile: { ...prefs.profile, enabled: false } } }, reg.cookie)).body.prefs;
  assert.equal(prefs.profile.enabled, false);
  assert.doesNotMatch(app.runtime.memoryHub.compose(uid, '课程', root, 'teaching'), /Vue 开发/);
  const key = await call('/settings/model-key', 'POST', { action: 'set', apiKey: 'a b' }, reg.cookie);
  assert.equal(key.status, 200, '短密钥和空白可保存');
  const soul = await call('/agent-minds/teaching', 'POST', { soul: { enabled: true, role: '严谨的课程设计师', style: '简洁', boundary: '不杜撰' } }, reg.cookie);
  assert.equal(soul.status, 200);
  assert.equal((await call('/agent-minds/office', 'GET', undefined, reg.cookie)).body.mind.soul.role === '严谨的课程设计师', false, 'Agent 隔离');
  app.runtime.memory(uid).remember({ text: '学生需要分层次练习', kind: 'fact' });
  assert.equal((await call('/agent-minds/teaching', 'GET', undefined, reg.cookie)).body.mind.memories.length, 1);
  assert.match(app.runtime.memoryHub.compose(uid, '学生', root, 'teaching'), /学生需要分层次练习/);
  assert.match((await call('/agent-minds/teaching/context', 'GET', undefined, reg.cookie)).body.text, /严谨的课程设计师/);

  // 非法平台的写接口只能回一个 404，不能先写 404 再写 200（第二次写响应会抛 ERR_HTTP_HEADERS_SENT）
  const bad = await call('/agent-minds/no-such-platform/remember', 'POST', { title: 't', summary: 's' }, reg.cookie);
  assert.equal(bad.status, 404, '非法平台 remember 回 404');
  assert.equal((await call('/agent-minds/no-such-platform/forget', 'POST', { id: 'x' }, reg.cookie)).status, 404, '非法平台 forget 回 404');

  // 旧版本写出的灵魂文件可能缺字段：缺的部分回落到平台默认设定，而不是变成空白
  const soulFile = join(root, '.data', 'agent-minds', uid, 'teaching.json');
  writeFileSync(soulFile, JSON.stringify({ soul: { role: '只写过角色' } }));
  const partial = (await call('/agent-minds/teaching', 'GET', undefined, reg.cookie)).body.mind.soul;
  assert.equal(partial.role, '只写过角色');
  assert.equal(partial.style, defaultSoul('teaching').style, '缺的风格回落到平台默认值');
  assert.equal(partial.enabled, true, '没写开关视为启用');
  // 用户主动删空某一项是有效操作：保存后要保持为空，不能被默认值填回来
  writeFileSync(soulFile, JSON.stringify({ soul: { role: '只写过角色', style: '' } }));
  assert.equal((await call('/agent-minds/teaching', 'GET', undefined, reg.cookie)).body.mind.soul.style, '', '主动清空的项保持为空');

  // 记忆与灵魂都按账号隔离：另一个账号看不到这里的任何东西
  const other = await call('/auth/register', 'POST', { account: 'profile.other', password: 'Profile123', name: '另一个老师', role: 'teacher' });
  assert.equal(other.status, 201);
  const otherMind = (await call('/agent-minds/teaching', 'GET', undefined, other.cookie)).body.mind;
  assert.equal(otherMind.memories.length, 0, '另一个账号看不到别人的记忆');
  assert.equal(otherMind.soul.role, defaultSoul('teaching').role, '另一个账号看到的是默认灵魂');
  console.log('profile/mind API regression passed');
} finally { server.close(); }
