/**
 * 真实 HTTP 模型链路验证：用一个「假的 OpenAI 兼容服务」代替真模型，走的却是**真网络 + 真 SSE 解析 + 真工具循环**。
 *
 * 与 model-gate-test 的分工：
 *   - model-gate-test 关心「没有模型时不许假装」（403/409 与代码层无脚本模型）；
 *   - 本脚本关心「有模型时链路真的通」：`SUPEREDU_MODEL_BASE_URL` 指向本机桩服务，
 *     计划 JSON、工具调用参数都从 HTTP 流里解析出来，产物落盘才算通过。
 */
import { createServer as createHttpServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const checks = [];
function record(name, ok, detail = '') {
  checks.push({ name, ok });
  console.log((ok ? '  \u2713 ' : '  \u2717 ') + name + (detail ? '  — ' + detail : ''));
}

const PLAN = {
  steps: [
    { title: '检索课程证据', acceptance: '至少命中 1 条教材片段', kind: 'search' },
    { title: '撰写教学设计', acceptance: '含目标/过程/评价三段', kind: 'draft' },
    { title: '自检与复核', acceptance: '逐条对齐验收标准', kind: 'verify' },
  ],
};

function sse(res, payload) {
  res.write('data: ' + JSON.stringify(payload) + '\n\n');
}

/** 极简 OpenAI 兼容桩：按 messages 内容决定「回计划」还是「回工具调用」 */
function startModelStub(port) {
  const server = createHttpServer((req, res) => {
    if (!req.url?.endsWith('/chat/completions')) {
      res.writeHead(404).end('{}');
      return;
    }
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      const messages = body.messages ?? [];
      const lastUserIdx = messages.map((m) => m.role).lastIndexOf('user');
      const lastUser = String(messages[lastUserIdx]?.content ?? '');
      const stepKind = (lastUser.match(/"kind":"(search|reason|draft|render|verify)"/) ?? [])[1] ?? 'reason';
      const wanted = stepKind === 'search' ? 'kb.search' : stepKind === 'draft' ? 'doc.write' : '';
      const marker = 'STUB-ACTED:' + stepKind;
      // 历史里已有本步的「已行动」自述 → 这一轮收口（模拟真实模型拿到工具结果就停）
      const toolAfter = wanted === '' || messages.some((m) => String(m.content ?? '').includes(marker));
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      if (lastUser.includes('SUPEREDU_PLAN_REQUEST')) {
        sse(res, { choices: [{ delta: { content: '```json\n' + JSON.stringify(PLAN) + '\n```' } }] });
      } else if (lastUser.includes('SUPEREDU_STEP') && wanted === 'kb.search' && !toolAfter) {
        sse(res, { choices: [{ delta: { content: 'STUB-ACTED:search 先查教材证据。' } }] });
        sse(res, {
          choices: [{
            delta: {
              tool_calls: [{ index: 0, id: 'call-kb', function: { name: 'kb.search', arguments: JSON.stringify({ q: '函数的定义与调用' }) } }],
            },
          }],
        });
      } else if (lastUser.includes('SUPEREDU_STEP') && !toolAfter) {
        sse(res, { choices: [{ delta: { content: 'STUB-ACTED:draft 开始成稿。' } }] });
        sse(res, {
          choices: [{
            delta: {
              tool_calls: [{
                index: 0,
                id: 'call-1',
                function: {
                  name: 'doc.write',
                  arguments: JSON.stringify({
                    docType: 'lesson-plan',
                    title: '函数参数传递 教学设计',
                    content: [
                      '## 一、教学目标',
                      '- 知识目标：说清值传递与引用传递的区别，能判断一段代码的输出',
                      '- 能力目标：能在 10 分钟内改写一个函数，使它按引用交换两个变量',
                      '- 素养目标：养成先画内存图再写代码的习惯',
                      '## 二、学情与重难点',
                      '- 学情：已掌握函数定义与调用，但对内存模型只有模糊印象',
                      '- 重点：参数入栈与作用域变化；难点：为什么交换函数对基本类型无效',
                      '## 三、教学过程（45 分钟）',
                      '- 导入 5 分钟：用「交换两个变量的函数不生效」制造认知冲突',
                      '- 新知 15 分钟：内存图演示 + 对比实验（值传递 / 引用传递）',
                      '- 实训 20 分钟：分组改写交换函数并互相挑错',
                      '- 总结 5 分钟：回扣目标，留 1 个变式问题',
                      '## 四、评价设计',
                      '- 过程性：内存图绘制 + 实验记录表；结果性：变式题正确率不低于 80%',
                    ].join('\n'),
                  }),
                },
              }],
            },
          }],
        });
      } else {
        sse(res, { choices: [{ delta: { content: '本步已完成，产物已落盘。' } }] });
      }
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

const PORT = Number(process.env.SUPEREDU_HTTP_MODEL_PORT ?? 8911);
const APP_PORT = PORT + 1;
const root = mkdtempSync(join(tmpdir(), 'superedu-http-model-'));

const stub = await startModelStub(PORT);
const { createApp } = await import('../services/api/src/app.ts');
const app = createApp({
  workspaceRoot: root,
  dataDir: join(root, '.data'),
  env: { SUPEREDU_MODEL_BASE_URL: 'http://127.0.0.1:' + PORT + '/v1', SUPEREDU_MODEL_NAME: 'fake-model', SUPEREDU_MODEL_API_KEY: 'test-key-1234' },
});

const handler = createHttpServer((req, res) => {
  app.router.handle(req, res).then((matched) => {
    if (!matched) res.writeHead(404).end('{}');
  }).catch((err) => {
    if (!res.headersSent) res.writeHead(500).end(JSON.stringify({ error: String(err) }));
  });
});
await new Promise((resolve) => handler.listen(APP_PORT, '127.0.0.1', resolve));
const BASE = 'http://127.0.0.1:' + APP_PORT + '/api/v1';

console.log('\n== 1. 模型状态来自环境变量（真 HTTP 链路） ==');
const health = await (await fetch(BASE + '/health')).json();
record('配了 baseUrl+模型名就报就绪', health.modelState?.ready === true, health.model);
record('就绪时不再给「去配置」的提示', !health.modelState?.hint, String(health.modelState?.hint ?? ''));

const login = await fetch(BASE + '/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ account: 'zhang.teacher', password: 'Teach@2026' }),
});
const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];

console.log('\n== 2. 计划由模型经 HTTP 返回（不是本地模板） ==');
const submit = await fetch(BASE + '/tasks', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
  body: JSON.stringify({ platform: 'teaching', prompt: '为函数参数传递生成一份教案', role: 'teacher' }),
});
const created = await submit.json();
record('任务被受理', submit.status === 202 && Boolean(created.taskId), 'status=' + submit.status);

let snapshot = null;
for (let i = 0; i < 160; i += 1) {
  snapshot = await (await fetch(BASE + '/tasks/' + created.taskId, { headers: { Cookie: cookie } })).json();
  if (snapshot.status === 'completed' || snapshot.status === 'failed') break;
  await new Promise((r) => setTimeout(r, 250));
}
record('任务跑到终态', snapshot?.status === 'completed', 'status=' + snapshot?.status + ' summary=' + String(snapshot?.summary ?? '').slice(0, 40));
const planSteps = snapshot?.plan ?? [];
record('计划步骤来自桩模型（标题与桩返回一致）',
  planSteps.map((s) => s.title).join('|') === PLAN.steps.map((s) => s.title).join('|'),
  'plan=' + planSteps.map((s) => s.title).join(' / ') + ' keys=' + Object.keys(snapshot ?? {}).join(','));

console.log('\n== 3. 工具调用与产物（SSE 流里解析出的 tool_calls） ==');
const replay = await (await fetch(BASE + '/tasks/' + created.taskId + '/replay', { headers: { Cookie: cookie } })).json();
const events = (replay.frames ?? []).map((f) => f.event ?? f);
const toolStarts = events.filter((e) => e.type === 'tool.start').map((e) => e.tool);
record('出现 doc.write 工具调用', toolStarts.includes('doc.write'), toolStarts.join(',') || '无');
record('工具调用开合配对', events.filter((e) => e.type === 'tool.start').length === events.filter((e) => e.type === 'tool.end').length,
  'start=' + events.filter((e) => e.type === 'tool.start').length);
record('产物已登记', (snapshot?.artifacts ?? []).length > 0, '产物=' + (snapshot?.artifacts ?? []).length);
const doc = (snapshot?.artifacts ?? [])[0];
record('产物标题来自模型给的参数', String(doc?.title ?? '') === '函数参数传递 教学设计', String(doc?.title ?? ''));

handler.close();
stub.close();
rmSync(root, { recursive: true, force: true });

const passed = checks.filter((c) => c.ok).length;
console.log('\n===== 结果：' + passed + '/' + checks.length + ' 项通过 =====');
process.exit(passed === checks.length ? 0 : 1);