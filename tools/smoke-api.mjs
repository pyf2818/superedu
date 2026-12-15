/**
 * 端到端冒烟测试：验证「知识库 → 任务 → 事件流 → 产物 → 验证」全链路真实可用。
 * 用法：
 *   node tools/smoke-api.mjs            # 服务已启动时
 *   node tools/smoke-api.mjs --spawn    # 由脚本自己拉起服务（推荐）
 * 退出码 0 表示全部通过。
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { officeFlow } from './smoke-office.mjs';
import { competitionFlow } from './smoke-competition.mjs';
import { plazaFlow } from './smoke-plaza.mjs';
import { plazaWorkFlow } from './smoke-plaza-work.mjs';
import { plazaReportFlow } from './smoke-plaza-report.mjs';
import { settingsFlow } from './smoke-settings.mjs';
import { settingsDeepFlow } from './smoke-settings-deep.mjs';
import { documentFlow } from './smoke-docs.mjs';
import { libraryFlow } from './smoke-library.mjs';
import { practiceFlow } from './smoke-practice.mjs';
import { replayFlow } from './smoke-replay.mjs';
import { cockpitFlow } from './smoke-cockpit.mjs';
import { orgSafetyFlow } from './smoke-safety.mjs';
import { browserFlow } from './smoke-browser.mjs';
import { createAuthKit } from './smoke-auth.mjs';
import { withModelStub } from './fixtures/model-stub-env.mjs';

const withSpawn = process.argv.includes('--spawn');
/** --spawn 时用独立端口和一次性工作区：不跟已运行的开发服务抢 8787，也不往开发工作区写假数据 */
const SPAWN_PORT = Number(process.env.SUPEREDU_SMOKE_PORT ?? 8899);
const BASE = process.env.SUPEREDU_API ?? (withSpawn ? 'http://localhost:' + SPAWN_PORT + '/api/v1' : 'http://localhost:8787/api/v1');
const WORKSPACE = process.env.SUPEREDU_WORKSPACE ?? join(process.cwd(), '.tmp', 'smoke-workspace');
const checks = [];

function record(name, ok, detail = '') {
  checks.push({ name, ok });
  console.log((ok ? '  \u2713 ' : '  \u2717 ') + name + (detail ? '  — ' + detail : ''));
}

async function waitHealth(timeoutMs = 25000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(BASE + '/health');
      if (res.ok) return await res.json();
    } catch {
      /* 服务尚未就绪 */
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('服务未在超时时间内就绪');
}

async function readStream(taskId, who = 'teacher', timeoutMs = 90000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const events = [];
  try {
    // 事件流同样需要会话：SSE 在浏览器里自动带 Cookie，脚本这里显式带上
    const res = await fetch(BASE + '/tasks/' + taskId + '/stream', {
      signal: controller.signal,
      headers: { Cookie: await authKit.loginAs(who) },
    });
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
          /* 忽略坏帧 */
        }
      }
      if (events.some((e) => e.type === 'task.completed' || e.type === 'task.failed')) break;
    }
  } catch {
    /* 超时或连接中断：由断言体现 */
  }
  clearTimeout(timer);
  return events;
}

// 认证套件在 tools/smoke-auth.mjs：登录、按声明身份选会话、越权断言都在那里
const authKit = createAuthKit({ base: BASE });
const json = authKit.json;
const authFetch = authKit.authFetch;

/** 检索前权限收口：谁能看到哪些库，是本项目最不能出错的一条线 */
async function permissionFlow() {
  console.log('\n== 2. 知识库权限前置 ==');
  const teacher = await json('/kb/bases?role=teacher&ownerId=u-teacher-001');
  const student = await json('/kb/bases?role=student&ownerId=u-student-001');
  const teacherIds = (teacher.body?.items ?? []).map((b) => b.id);
  const studentIds = (student.body?.items ?? []).map((b) => b.id);

  record('教师可见本人私有备课库', teacherIds.includes('kb-teacher-private'), teacherIds.join(', '));
  record('学生可见库与教师私有库无交集',
    !studentIds.includes('kb-teacher-private') && studentIds.every((id) => !id.startsWith('kb-mine-u-teacher')),
    studentIds.join(', '));

  const scoped = await json('/kb/search?role=student&q=' + encodeURIComponent('单元教学设计 私有草稿'));
  const items = scoped.body?.items ?? [];
  record('学生端检索结果不含教师私有库来源',
    items.every((i) => !String(i.docId ?? '').includes('private') && !String(i.docTitle ?? '').includes('私有')),
    '命中 ' + items.length + ' 条，来源=' + JSON.stringify(scoped.body?.scopedBases ?? []));

  const peek = await json('/kb/search?role=student&ownerId=u-student-001&baseIds=kb-teacher-private&q=' + encodeURIComponent('单元教学设计'));
  record('学生端点名他人私有库时被过滤为空（fail closed）',
    (peek.body?.scopedBases ?? []).length === 0 && (peek.body?.items ?? []).length === 0,
    'scoped=' + JSON.stringify(peek.body?.scopedBases ?? []));

  const teacherHits = await json('/kb/search?role=teacher&q=' + encodeURIComponent('函数 参数传递'));
  record('教师端可检索到课程与私有资料', (teacherHits.body?.items ?? []).length >= 1, '命中 ' + (teacherHits.body?.items ?? []).length + ' 条');
}

async function tutorFlow() {
  console.log('\n== 6. 学生端助学链路（M2） ==');
  const student = 'u-student-001';

  const material = await json('/kb/documents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'student',
      ownerId: student,
      title: '第 3 章 函数与模块 复习要点',
      text: '# 第 3 章 函数与模块\n\n## 3.2 参数传递与可变对象\n- 参数传递是对象引用传递，形参与实参指向同一对象。\n- 列表是可变对象，函数内原地修改会反映到外部。\n',
    }),
  });
  record('学生可上传本人资料并完成切分索引', material.status === 201 && (material.body?.chunks ?? 0) >= 1,
    'chunks=' + material.body?.chunks + ' base=' + material.body?.baseId);
  record('上传目标被强制收敛到本人私有库', String(material.body?.baseId ?? '').startsWith('kb-mine-'),
    String(material.body?.baseId ?? ''));

  const bases = await json('/kb/bases?role=student&ownerId=' + student);
  const ids = (bases.body?.items ?? []).map((b) => b.id);
  record('学生可见库不含教师私有库', !ids.includes('kb-teacher-private'), ids.join(', '));
  record('学生可见自己的个人库', ids.includes('kb-mine-' + student));

  const leaked = await json('/kb/documents?role=student&ownerId=' + student + '&baseId=kb-teacher-private');
  record('按 baseId 直查也无法读教师私有库', (leaked.body?.items?.length ?? 0) === 0,
    'items=' + (leaked.body?.items?.length ?? 0));

  const scoped = await json('/kb/search?role=student&ownerId=' + student + '&q=' + encodeURIComponent('参数传递 列表'));
  const hitMine = (scoped.body?.items ?? []).some((i) => i.docTitle.includes('函数与模块'));
  record('刚上传的资料立即可被检索命中', hitMine, '命中 ' + (scoped.body?.items?.length ?? 0) + ' 条');

  const submitted = await json('/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: 'study', role: 'student', userId: student, userName: '小林', prompt: '函数参数怎么传？为什么改了列表会影响外部，我不懂', sandbox: 'read-only' }),
  });
  record('学生答疑任务提交成功且路由到讲解意图', submitted.status === 202 && submitted.body?.intent === 'explain',
    'intent=' + submitted.body?.intent);

  // 这是学生提交的任务：事件流按归属放行，必须用学生自己的会话去订阅
  const events = await readStream(submitted.body?.taskId, 'student');
  const done = events.find((e) => e.type === 'task.completed');
  const animation = (done?.artifacts ?? []).find((a) => a.type === 'animation');
  record('讲解答疑产出可视化动画产物', Boolean(animation), animation?.fileName ?? '');
  record('事件流包含检索步骤（引用式答疑的前提）', events.some((e) => e.type === 'tool.start' && e.tool === 'kb.search'));

  if (animation) {
    const res = await authFetch('/artifacts/' + encodeURIComponent(animation.fileName) + '/raw');
    const html = res.ok ? await res.text() : '';
    const steps = (html.match(/data-step="/g) ?? []).length;
    record('动画讲解页可预览且含分步 + 自检 + 引用区',
      res.ok && /^\s*<!DOCTYPE html>/i.test(html) && steps >= 3 && /data-reveal/.test(html) && /讲解依据/.test(html)
        && (res.headers.get('content-security-policy') ?? '').includes('sandbox'),
      'steps=' + steps + ' size=' + Math.round(html.length / 1024) + 'KB');
  }

  // 收尾：删掉本次上传的复习资料，避免每次冒烟都在学生个人库里堆一份同名文档
  const docId = material.body?.docId;
  if (docId) {
    const removed = await json('/kb/documents/' + docId + '/remove', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'student' }),
    });
    record('学生可删除自己上传的资料', removed.status === 200 && removed.body?.removed === true, 'status=' + removed.status);
  }
}

let child;
async function main() {
  if (withSpawn) {
    // 自己拉起的服务跑在独立工作区：冒烟里的假源、假账号不能落到开发用的 .superedu-workspace 里
    child = spawn(process.execPath, ['services/api/src/server.ts'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: withModelStub({ SUPEREDU_WORKSPACE: WORKSPACE, SUPEREDU_PORT: String(SPAWN_PORT) }),
    });
    child.stdout.on('data', () => {});
    child.stderr.on('data', (buf) => process.stderr.write('[api] ' + String(buf)));
  }

  console.log('\n== 1. 服务与模型 ==');
  const health = await waitHealth();
  record('健康检查通过', health.ok === true, 'model=' + health.model);
  record('知识库已装载种子数据', (health.kb?.docs ?? 0) >= 4, JSON.stringify(health.kb));

  await authKit.authFlow(record);

  await permissionFlow();

  console.log('\n== 3. 提交备课任务并订阅事件流 ==');
  const submitted = await json('/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      platform: 'teaching',
      prompt: '为 Python 程序设计基础设计一节关于函数的定义与调用的教案，并生成配套课件网页',
      kbBaseIds: ['kb-python'],
      role: 'teacher',
    }),
  });
  const taskId = submitted.body?.taskId;
  record('任务已受理', submitted.status === 202 && Boolean(taskId), 'taskId=' + taskId + ' intent=' + submitted.body?.intent);
  if (!taskId) throw new Error('任务未创建，后续检查无法进行');

  const events = await readStream(taskId);
  const kinds = events.map((e) => e.type);
  record('收到 task.started 且含计划', kinds.includes('task.started') && (events.find((e) => e.type === 'task.started')?.plan?.length ?? 0) >= 3,
    '计划 ' + (events.find((e) => e.type === 'task.started')?.plan?.length ?? 0) + ' 步');
  record('模型流式输出已产生 token 事件', kinds.filter((k) => k === 'token').length > 0, kinds.filter((k) => k === 'token').length + ' 帧');
  record('工具调用被记录（tool.start/tool.end 成对）', kinds.filter((k) => k === 'tool.start').length > 0 &&
    kinds.filter((k) => k === 'tool.start').length === kinds.filter((k) => k === 'tool.end').length,
    kinds.filter((k) => k === 'tool.start').length + ' 次');
  record('检索证据以 citation 事件回流', kinds.includes('citation'));
  record('计划被持续更新', kinds.filter((k) => k === 'plan.updated').length >= 2, kinds.filter((k) => k === 'plan.updated').length + ' 次');
  record('任务正常结束', kinds.includes('task.completed') && !kinds.includes('task.failed'));

  const completed = events.find((e) => e.type === 'task.completed');
  const artifacts = completed?.artifacts ?? [];
  record('产出至少 2 个产物（教案 + 课件）', artifacts.length >= 2, artifacts.map((a) => a.type + ':' + a.status).join(', '));

  console.log('\n== 4. 产物验证（不信任模型自述） ==');
  const docArtifact = artifacts.find((a) => a.type === 'lesson-plan' || a.type === 'doc');
  const pageArtifact = artifacts.find((a) => a.type === 'courseware' || a.type === 'animation');

  const listed = await json('/artifacts');
  record('产物已落盘并可列出', (listed.body?.items?.length ?? 0) >= 2, '共 ' + (listed.body?.items?.length ?? 0) + ' 个文件');

  const mdFile = listed.body?.items?.find((i) => i.type === 'md');
  const htmlFile = listed.body?.items?.find((i) => i.type === 'html');
  record('教案 Markdown 已生成', Boolean(mdFile) && Boolean(docArtifact), mdFile?.name ?? '');
  record('课件 HTML 已生成', Boolean(htmlFile) && Boolean(pageArtifact), htmlFile?.name ?? '');

  if (mdFile) {
    const abs = join(WORKSPACE, 'artifacts', mdFile.name);
    const ok = existsSync(abs);
    const text = ok ? readFileSync(abs, 'utf8') : '';
    record('教案包含验收结构（≥3 个章节 + 引用标注 + 无占位符）',
      ok && (text.match(/^#{1,3} /gm) ?? []).length >= 3 && /\[\d+\]/.test(text) && !/TODO|待补充/.test(text),
      ok ? text.length + ' 字符' : '文件不存在');
  }

  if (htmlFile) {
    const abs = join(WORKSPACE, 'artifacts', htmlFile.name);
    const ok = existsSync(abs);
    const text = ok ? readFileSync(abs, 'utf8') : '';
    record('课件为可独立打开的单文件网页（DOCTYPE + 内联样式 + 交互脚本 + 中文）',
      ok && /^\s*<!DOCTYPE html>/i.test(text) && /<style/i.test(text) && /<script/i.test(text) && /lang="zh/.test(text),
      ok ? Math.round(text.length / 1024) + ' KB' : '文件不存在');
  }

  const streamed = htmlFile ? await authFetch('/artifacts/' + encodeURIComponent(htmlFile.name) + '/raw') : null;
  record('课件可通过接口预览且带 CSP sandbox 头',
    Boolean(streamed && streamed.ok && (streamed.headers.get('content-security-policy') ?? '').includes('sandbox')));

  console.log('\n== 5. 任务快照 ==');
  const snapshot = await json('/tasks/' + taskId);
  record('任务状态为终态且与事件流一致', ['completed', 'needs_revision'].includes(snapshot.body?.status ?? ''),
    'status=' + snapshot.body?.status + ' 修订项=' + (snapshot.body?.revisions?.length ?? 0));

  await tutorFlow();
  await officeFlow({ record, json, readStream, authFetch, base: BASE, workspace: WORKSPACE });
  await competitionFlow({ record, json, readStream, authFetch, base: BASE, workspace: WORKSPACE });
await plazaFlow({ record, json, readStream, authFetch, base: BASE, workspace: WORKSPACE });
  await plazaWorkFlow({ record, json, readStream, authFetch, base: BASE, workspace: WORKSPACE });
  await plazaReportFlow({ record, json, readStream, authFetch, base: BASE, workspace: WORKSPACE });
await settingsFlow({ record, json, readStream, authFetch, base: BASE, workspace: WORKSPACE });
  await settingsDeepFlow({ record, json, readStream, authFetch, base: BASE, workspace: WORKSPACE });
  await documentFlow({ record, json, readStream, authFetch, base: BASE, workspace: WORKSPACE });
await libraryFlow({ record, json, readStream, authFetch, base: BASE, workspace: WORKSPACE });
await practiceFlow({ record, json, readStream, authFetch, base: BASE, workspace: WORKSPACE });
await replayFlow({ record, json, readStream, base: BASE, workspace: WORKSPACE, taskId });
await cockpitFlow({ record, json, readStream, authFetch, base: BASE, workspace: WORKSPACE });
await orgSafetyFlow({ record, json, authFetch, base: BASE, workspace: WORKSPACE });
await browserFlow({ record, json, authFetch, base: BASE, workspace: WORKSPACE });

  const failed = checks.filter((c) => !c.ok);
  console.log('\n===== 结果：' + (checks.length - failed.length) + '/' + checks.length + ' 项通过 =====');
  if (failed.length) {
    for (const item of failed) console.log('  未通过：' + item.name);
  }
  return failed.length === 0;
}

let code = 1;
try {
  code = (await main()) ? 0 : 1;
} catch (err) {
  console.error('冒烟测试异常终止：' + (err instanceof Error ? err.message : String(err)));
  code = 1;
} finally {
  if (child) child.kill();
}
process.exit(code);