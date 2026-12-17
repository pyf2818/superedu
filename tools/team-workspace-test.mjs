/**
 * 子智能体协作 + 真实工作空间验证（自带服务，独立端口与临时工作区）。
 * 断言只落在可核对的事实上：事件流里的分派/成员边界、绑定目录里真实出现的产物文件、被拒的非法路径。
 * 用法：node tools/team-workspace-test.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAuthKit } from './smoke-auth.mjs';
import { withModelStub } from './fixtures/model-stub-env.mjs';

const PORT = Number(process.env.SUPEREDU_TEAM_PORT ?? 8903);
const BASE = 'http://localhost:' + PORT + '/api/v1';
const WORKSPACE = join(process.cwd(), '.tmp', 'team-workspace');
let pass = 0;
let fail = 0;

function ok(name, cond, extra = '') {
  if (cond) {
    pass += 1;
    console.log('  \u2713 ' + name + (extra ? '  — ' + extra : ''));
  } else {
    fail += 1;
    console.log('  \u2717 ' + name + (extra ? '  — ' + extra : ''));
  }
}

async function waitHealth(timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(BASE + '/health');
      if (res.ok) return await res.json();
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('服务未在超时时间内就绪');
}

async function readStream(taskId, cookie, timeoutMs = 90000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const events = [];
  try {
    const res = await fetch(BASE + '/tasks/' + taskId + '/stream', { signal: controller.signal, headers: { Cookie: cookie } });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const part of parts) {
        const line = part.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        try {
          events.push(JSON.parse(line.slice(6)));
        } catch {
          /* 坏帧忽略 */
        }
      }
      if (events.some((e) => e.type === 'task.completed' || e.type === 'task.failed')) break;
    }
  } catch {
    /* 超时由断言体现 */
  }
  clearTimeout(timer);
  return events;
}

const child = spawn(process.execPath, ['services/api/src/server.ts'], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: withModelStub({ SUPEREDU_WORKSPACE: WORKSPACE, SUPEREDU_PORT: String(PORT) }),
});
child.stdout.on('data', () => {});
child.stderr.on('data', (buf) => process.stderr.write('[api] ' + String(buf)));

const kit = createAuthKit({ base: BASE });
const json = kit.json;
let tempBound;

try {
  await waitHealth();
  const teacherCookie = await kit.loginAs('teacher');

  console.log('\n== 1. 工作空间：真实目录浏览 ==');
  const current = await json('/workspace/current');
  ok('默认未绑定，工作目录是应用工作区', current.status === 200 && current.body?.bound === false, String(current.body?.path));
  ok('默认工作目录与默认路径一致', current.body?.path === current.body?.defaultPath);

  const home = await json('/workspace/browse');
  ok('不带路径时从用户主目录开始浏览', home.status === 200 && home.body?.path === homedir(), String(home.body?.path));
  ok('返回可用盘符/挂载根', (home.body?.roots ?? []).length >= 1, (home.body?.roots ?? []).map((r) => r.name).join(','));
  const homeDirs = home.body?.dirs ?? [];
  ok('真实列出子目录（含路径，不是假列表）', homeDirs.length > 0 && homeDirs.every((d) => d.path.startsWith(home.body.path)),
    '共 ' + homeDirs.length + ' 个子目录');
  ok('主目录有上级可回退', home.body?.parent !== null);

  // 越界浏览（主目录/绑定工作区/配置根目录之外）一律 403，不列内容——浏览沙箱收口后的新口径
  const deep = await json('/workspace/browse?path=' + encodeURIComponent(join(process.cwd(), 'agent-runtime')));
  ok('越出根目录集合的浏览被拒（403，不列内容）', deep.status === 403 && deep.body?.error === 'out_of_scope',
    'status=' + deep.status + ' ' + String(deep.body?.error));
  const homeSub = await json('/workspace/browse?path=' + encodeURIComponent(join(homedir(), 'AppData')));
  ok('主目录子树内可正常浏览', homeSub.status === 200 && homeSub.body?.path === join(homedir(), 'AppData'),
    String(homeSub.body?.path));
  const missing = await json('/workspace/browse?path=' + encodeURIComponent(join(homedir(), '不存在的目录-xyz')));
  ok('目录不存在时返回原因而不是空列表', missing.status === 200 && typeof missing.body?.error === 'string', String(missing.body?.error));

  console.log('\n== 2. 工作空间：绑定与校验 ==');
  // 新口径：绑定只允许用户主目录子树（或 SUPEREDU_WORKSPACE_ROOTS 扩展根），
  // 因此测试目录建在主目录下而不是 tmpdir()（后者在本机解析到别的用户主目录，会被绑定策略拒）
  tempBound = mkdtempSync(join(homedir(), 'superedu-bound-'));
  const bound = await json('/workspace/bind', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: tempBound }),
  });
  ok('绑定真实目录成功', bound.status === 200 && bound.body?.bound === true && bound.body?.path === tempBound, String(bound.body?.path));
  const afterBind = await json('/workspace/current');
  ok('绑定后 current 指向该目录', afterBind.body?.bound === true && afterBind.body?.path === tempBound);

  const driveRoot = await json('/workspace/bind', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: process.platform === 'win32' ? 'C:\\' : '/' }),
  });
  ok('盘符根目录被拒', driveRoot.status === 400 && driveRoot.body?.error === 'drive_root', String(driveRoot.body?.error));

  const ghost = await json('/workspace/bind', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: join(tmpdir(), '这个目录不存在-' + Date.now()) }),
  });
  ok('不存在的目录被拒', ghost.status === 400 && ghost.body?.error === 'missing', String(ghost.body?.error));

  const relative = await json('/workspace/bind', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: 'relative/dir' }),
  });
  ok('相对路径被拒', relative.status === 400 && ['not_absolute', 'missing'].includes(relative.body?.error), String(relative.body?.error));

  const stillBound = await json('/workspace/current');
  ok('非法绑定不覆盖已有绑定', stillBound.body?.path === tempBound);

  console.log('\n== 3. 多智能体协作：分派与成员边界 ==');
  const submitted = await json('/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      platform: 'teaching',
      prompt: '为 Python 程序设计基础设计一节关于函数的定义与调用的教案，并生成配套课件网页',
      kbBaseIds: ['kb-python'],
      multiAgent: true,
    }),
  });
  ok('协作任务已受理', submitted.status === 202 && Boolean(submitted.body?.taskId), 'taskId=' + submitted.body?.taskId);
  const events = await readStream(submitted.body?.taskId, teacherCookie);
  const kinds = events.map((e) => e.type);

  const plan = events.find((e) => e.type === 'subagent.plan');
  ok('先出团队分派（subagent.plan）', Boolean(plan));
  const team = plan?.team ?? [];
  const assignment = plan?.assignments ?? [];
  ok('分派覆盖全部计划步骤', assignment.length >= 3, assignment.length + ' 步');
  ok('分派里至少有检索员/撰写员/排版员/校验员', ['检索员', '撰写员', '排版员', '校验员'].every((name) => team.some((m) => m.agentName === name)),
    team.map((m) => m.agentName + '(' + m.steps.length + ')').join(' '));
  ok('每个成员都写了职责', team.every((m) => typeof m.role === 'string' && m.role.length >= 4));

  const starts = events.filter((e) => e.type === 'subagent.start');
  const dones = events.filter((e) => e.type === 'subagent.done');
  ok('成员逐个开工（subagent.start）', starts.length === assignment.length, starts.length + ' 次开工');
  ok('成员逐个交付（subagent.done）', dones.length === assignment.length, dones.length + ' 次交付');
  ok('开工事件带工具白名单', starts.every((s) => Array.isArray(s.tools) && s.tools.length >= 2), '首例 ' + JSON.stringify(starts[0]?.tools));

  // 每一步内的工具调用都必须落在该成员白名单内：按事件顺序把 tool.start 归到当前成员
  let active = null;
  const violations = [];
  for (const event of events) {
    if (event.type === 'subagent.start') active = event;
    else if (event.type === 'subagent.done') active = null;
    else if (event.type === 'tool.start' && active && !active.tools.includes(event.tool)) {
      violations.push(active.agentName + '→' + event.tool);
    }
  }
  ok('没有任何工具调用越出成员白名单', violations.length === 0, violations.join(' ') || '0 处越权');

  ok('进度事件回流（subagent.progress）', kinds.filter((k) => k === 'subagent.progress').length >= 1,
    kinds.filter((k) => k === 'subagent.progress').length + ' 条进度');
  ok('任务正常完成且汇总里点名协作', kinds.includes('task.completed') && /子智能体协作/.test(events.find((e) => e.type === 'task.completed')?.summary ?? ''),
    String(events.find((e) => e.type === 'task.completed')?.summary).slice(0, 60));
  ok('工具调用仍成对出现', kinds.filter((k) => k === 'tool.start').length === kinds.filter((k) => k === 'tool.end').length);

  console.log('\n== 4. 产物落进用户自己选的目录 ==');
  const artifactsDir = join(tempBound, 'artifacts');
  const files = existsSync(artifactsDir) ? readdirSync(artifactsDir) : [];
  ok('绑定目录下出现 artifacts/', existsSync(artifactsDir), artifactsDir);
  ok('产物文件真实存在', files.length >= 2, files.slice(0, 3).join(','));

  console.log('\n== 5. 后台执行口径 ==');
  const background = await json('/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: 'office', prompt: '写一份暑期实训安排通知', background: true, multiAgent: false }),
  });
  ok('后台任务受理并回执 background=true', background.status === 202 && background.body?.background === true, 'taskId=' + background.body?.taskId);
  const listed = await json('/tasks');
  ok('任务列表带后台进行中计数', listed.status === 200 && typeof listed.body?.background === 'number', 'background=' + listed.body?.background);
  const running = await json('/tasks?status=running');
  ok('按状态过滤可用（后台面板数据源）', running.status === 200 && Array.isArray(running.body?.items));

  // 关掉协作就得真的没有分派：开关不能只是界面上的装饰
  const solo = await json('/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: 'teaching', prompt: '写一份暑期实训安排通知', kbBaseIds: ['kb-python'], multiAgent: false }),
  });
  const soloEvents = await readStream(solo.body?.taskId, teacherCookie);
  ok('单智能体模式不出现分派事件（multiAgent=false 生效）',
    soloEvents.length > 0 && !soloEvents.some((e) => e.type.startsWith('subagent.')),
    soloEvents.length + ' 帧，无 subagent 事件');

  console.log('\n== 6. 解绑与游客边界 ==');
  const unbound = await json('/workspace/unbind', { method: 'POST' });
  ok('解绑回到默认工作区', unbound.status === 200 && unbound.body?.bound === false, String(unbound.body?.path));

  const guest = await fetch(BASE + '/auth/guest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const guestCookie = (guest.headers.get('set-cookie') ?? '').split(';')[0];
  const guestBrowse = await fetch(BASE + '/workspace/browse', { headers: { Cookie: guestCookie } });
  ok('游客不能浏览本机目录（403）', guestBrowse.status === 403, 'status=' + guestBrowse.status);
  const guestBind = await fetch(BASE + '/workspace/bind', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
    body: JSON.stringify({ path: tmpdir() }),
  });
  const guestBindBody = await guestBind.text();
  ok('游客不能绑定本机目录（403/409 拒绝，并说明原因）',
    [403, 409].includes(guestBind.status) && /guest|游客/.test(guestBindBody),
    'status=' + guestBind.status);

  const anon = await fetch(BASE + '/workspace/current');
  ok('未登录访问工作空间被拒（401）', anon.status === 401, 'status=' + anon.status);
} catch (err) {
  fail += 1;
  console.error('测试异常终止：' + (err instanceof Error ? err.message : String(err)));
} finally {
  child.kill();
  if (tempBound && existsSync(tempBound)) rmSync(tempBound, { recursive: true, force: true });
  console.log('\n===== 结果：' + pass + '/' + (pass + fail) + ' 项通过 =====');
  if (fail > 0) console.log('存在未通过项');
  process.exit(fail === 0 ? 0 : 1);
}