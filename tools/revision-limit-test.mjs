/**
 * 自修轮次上限验证（端到端）：假模型反复产出坏 HTML，验真必然失败。
 * 断言：自修 2 轮后止损（不再无限重试），产物落 failed 终态，
 *       finalize 不把 failed 翻回 ready，任务判 needs_revision，事件流给出明确提示。
 *
 * 用法：node tools/revision-limit-test.mjs
 */
process.env.SUPEREDU_SKIP_BROWSER_VERIFY = '1';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRuntime } from '../agent-runtime/src/index.ts';

let pass = 0;
const fails = [];
function ok(cond, name, extra = '') {
  if (cond) pass += 1;
  else fails.push(name + (extra ? ' → ' + extra : ''));
}

/** 假模型：出一步计划，然后反复调 page.build 产出缺 DOCTYPE 的坏 HTML */
function badHtmlProvider(state) {
  return {
    id: 'fake-bad-html', label: '假模型（自修上限自测）', kind: 'remote',
    capabilities: ['reasoning.long', 'code.generation'], available: () => true,
    async *stream(req) {
      const text = req.messages.map((m) => String(m.content)).join('\n');
      if (text.includes('SUPEREDU_PLAN_REQUEST')) {
        yield { type: 'delta', text: JSON.stringify({ steps: [{ title: '生成课件', acceptance: '产出 HTML', kind: 'render' }] }) };
        yield { type: 'done', reason: 'stop' };
        return;
      }
      // 每轮都尝试重建：上限生效后，模型会看到「请勿再重试」提示
      if (state.builds < 6 && !text.includes('请勿再重试')) {
        state.builds += 1;
        yield {
          type: 'tool_call',
          call: {
            id: 'tc-build-' + state.builds, name: 'page.build',
            args: { title: '坏课件', html: '<html><body>缺 DOCTYPE 但内容够长 ' + '占位'.repeat(150) + '</body></html>' },
          },
        };
        yield { type: 'done', reason: 'tool_calls' };
        return;
      }
      yield { type: 'delta', text: '尝试结束' };
      yield { type: 'done', reason: 'stop' };
    },
  };
}

const tmp = mkdtempSync(join(tmpdir(), 'revision-limit-'));
const state = { builds: 0 };
const runtime = createRuntime({ workspaceRoot: tmp, stateRoot: tmp, providers: [badHtmlProvider(state)] });
const { taskId } = runtime.submit({
  platform: 'teacher', intent: 'courseware', prompt: '做一个坏课件来验证自修上限',
  kbBaseIds: [], sandbox: 'workspace-write',
  user: { id: 't1', name: '张老师', role: 'teacher' },
});

// 等任务收口
const started = Date.now();
let status = '';
while (Date.now() - started < 30000) {
  const snap = runtime.get(taskId);
  if (snap && ['completed', 'needs_revision', 'failed', 'cancelled'].includes(snap.status)) {
    status = snap.status;
    break;
  }
  await new Promise((r) => setTimeout(r, 100));
}

const snap = runtime.get(taskId);
const frames = runtime.log(taskId).map((f) => JSON.stringify(f.event)).join('\n');
ok(['completed', 'needs_revision', 'failed'].includes(status), '任务跑到终态', 'status=' + status);
ok(state.builds <= 3, '自修在有限轮内止损，没有无限重试', 'builds=' + state.builds);
ok(frames.includes('已达 2 轮上限'), '事件流给出自修上限提示');
ok(snap.artifacts.length >= 1, '产物仍在清单里');
ok(snap.artifacts.some((a) => a.status === 'failed'), '超限产物落 failed 终态（未被翻回 ready）',
  JSON.stringify(snap.artifacts.map((a) => a.status)));
ok(status === 'needs_revision', '任务判 needs_revision（坏页面不交付）', 'status=' + status);

try { rmSync(tmp, { recursive: true, force: true }); } catch { /* 浏览器 profile 可能占用，忽略 */ }

if (fails.length) {
  console.error('✘ 失败 ' + fails.length + ' 项：\n' + fails.map((f) => '  - ' + f).join('\n'));
  process.exitCode = 1;
} else {
  console.log('✓ 自修轮次上限验证通过（' + pass + '/' + pass + '）');
}
