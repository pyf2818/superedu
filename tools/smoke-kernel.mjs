/**
 * 内核端到端冒烟：真服务 + 真会话 + 真任务。
 * 断言的是「内核换了实现，前端契约与任务链路都不变」：事件照旧、任务照旧收尾、计划视图照旧更新。
 *
 * 注意（2026-12-15）：这里**不再有 pi 内核开关**。产品只有一条执行路径（计划驱动内核），
 * `SUPEREDU_KERNEL=pi` 已从运行时移除；pi 语义实现保留在 agent-runtime/src/core/pi-*.ts 作为参考。
 * 本脚本因此就是「默认内核」的端到端冒烟，脚本名保留是为了不打乱既有的 npm script 引用。
 * 用法：node tools/smoke-kernel.mjs（自带拉起服务，跑完自己关）
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createAuthKit } from './smoke-auth.mjs';
import { withModelStub } from './fixtures/model-stub-env.mjs';

// 端口避开本机电脑控制代理（local-agent 默认 8791）：撞端口会让服务起不来，
// 表现为「服务未在超时时间内就绪」，很容易被误判成内核坏了
const PORT = Number(process.env.KERNEL_PORT ?? 8793);
const BASE = 'http://localhost:' + PORT + '/api/v1';
const WORKSPACE = join(process.cwd(), '.tmp', 'kernel-ws');
mkdirSync(WORKSPACE, { recursive: true });

const checks = [];
function record(name, ok, detail = '') {
  checks.push(ok);
  console.log((ok ? '  \u2713 ' : '  \u2717 ') + name + (detail ? '  — ' + detail : ''));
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
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('服务未在超时时间内就绪');
}

const kit = createAuthKit({ base: BASE });

async function readStream(taskId) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  const events = [];
  try {
    const res = await fetch(BASE + '/tasks/' + taskId + '/stream', { signal: controller.signal, headers: { Cookie: await kit.loginAs('teacher') } });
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
    /* 超时由断言体现 */
  }
  clearTimeout(timer);
  return events;
}

let child;
async function main() {
  child = spawn(process.execPath, ['services/api/src/server.ts'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: withModelStub({ SUPEREDU_PORT: String(PORT), SUPEREDU_WORKSPACE: WORKSPACE }),
  });
  child.stdout.on('data', () => {});
  child.stderr.on('data', (buf) => process.stderr.write('[api] ' + String(buf)));

  console.log('\n== 内核端到端 ==');
  const health = await waitHealth();
  record('服务就绪', health.ok === true, 'model=' + health.model);

  const submitted = await kit.json('/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: 'teaching', prompt: '为 Python 程序设计基础设计一节关于函数定义与调用的教案', kbBaseIds: ['kb-python'], role: 'teacher' }),
  });
  record('任务提交成功', submitted.status === 202 && Boolean(submitted.body?.taskId), 'taskId=' + submitted.body?.taskId);

  const events = await readStream(submitted.body?.taskId);
  const hint = events.find((e) => e.type === 'thinking.hint');
  record('事件里有阶段提示（内核在推进）', Boolean(hint), hint?.stage ?? 'none');
  record('仍有增量文本事件（前端打字效果不变）', events.some((e) => e.type === 'token'), 'token 数=' + events.filter((e) => e.type === 'token').length);
  record('计划视图仍会更新', events.some((e) => e.type === 'plan.updated'));

  const done = events.find((e) => e.type === 'task.completed');
  record('任务正常收尾', Boolean(done), done ? String(done.summary).slice(0, 40) : 'none');
  record('收尾带非空结论', Boolean(done && String(done.summary).trim().length > 0));

  const tools = events.filter((e) => e.type === 'tool.start').map((e) => e.tool);
  record('每一步的工具调用都有开合配对', tools.length === events.filter((e) => e.type === 'tool.end').length,
    'start=' + tools.length + ' end=' + events.filter((e) => e.type === 'tool.end').length);

  const failed = events.find((e) => e.type === 'task.failed');
  record('没有异常失败事件', !failed, failed ? failed.code + ':' + failed.message : '');

  // 任务详情是前端刷新后复原界面的依据：内核换了，这份快照也必须对得上事件流
  const snapshot = await kit.json('/tasks/' + submitted.body?.taskId);
  record('任务详情与事件流一致', snapshot.body?.status === 'completed', 'status=' + snapshot.body?.status);
  record('任务详情记录了结论文本', String(snapshot.body?.summary ?? '').trim().length > 0);
}

main()
  .catch((err) => {
    checks.push(false);
    console.log('  \u2717 冒烟异常：' + (err instanceof Error ? err.message : String(err)));
  })
  .finally(() => {
    if (child) child.kill();
    const passed = checks.filter(Boolean).length;
    console.log('\n结果：' + passed + '/' + checks.length + ' 项通过');
    setTimeout(() => process.exit(passed === checks.length ? 0 : 1), 300);
  });