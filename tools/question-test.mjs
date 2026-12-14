/**
 * 问答通道验证：模型用 AskUserQuestion 提问 → 任务挂起并把问题发进事件流 → 界面回填答案 → 任务继续跑完。
 *
 * 为什么单独测：这条链跨了「协议工具 → 闸门 → 事件流 → 接口 → 界面」五层，
 * 任一层没接上，表现都是「模型问了但没人答，任务一直挂着」——不测就发现不了。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRuntime } from '../agent-runtime/src/index.ts';

let pass = 0;
let fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass += 1; console.log('  ✓ ' + name); }
  else { fail += 1; console.log('  ✗ ' + name + (extra ? '  → ' + extra : '')); }
}

/** 假模型：出计划 → 调用 AskUserQuestion → 拿到答案后收口 */
function fakeProvider(state) {
  return {
    id: 'fake-qa',
    label: '假模型（问答自测用）',
    kind: 'remote',
    capabilities: ['reasoning.long', 'fast.chat'],
    available: () => true,
    async *stream(req) {
      const text = req.messages.map((m) => String(m.content)).join('\n');
      if (text.includes('SUPEREDU_PLAN_REQUEST')) {
        yield { type: 'delta', text: JSON.stringify({ steps: [{ title: '向学生确认方向', acceptance: '拿到学生的选择', kind: 'reason' }] }) };
        yield { type: 'done', reason: 'stop' };
        return;
      }
      if (!state.asked) {
        state.asked = true;
        yield {
          type: 'tool_call',
          call: {
            id: 'tc-q1',
            name: 'AskUserQuestion',
            args: {
              questions: [{
                question: '接下来想先看哪种讲法？',
                header: '下一步',
                options: [{ label: '动画演示' }, { label: '文字讲解' }],
                multiSelect: false,
              }],
            },
          },
        };
        yield { type: 'done', reason: 'tool_calls' };
        return;
      }
      yield { type: 'delta', text: '好，那我们先看动画演示。' };
      yield { type: 'done', reason: 'stop' };
    },
  };
}

const tmp = mkdtempSync(join(tmpdir(), 'question-test-'));
const state = { asked: false };
const runtime = createRuntime({ workspaceRoot: tmp, stateRoot: tmp, providers: [fakeProvider(state)] });

console.log('\n[1] 模型提问 → 任务挂起');
const { taskId } = runtime.submit({
  platform: 'study',
  intent: 'explain',
  prompt: '先给我一个选择题',
  kbBaseIds: [],
  sandbox: 'workspace-write',
  user: { id: 'u-stu-1', name: '小林', role: 'student' },
});

/** 等事件出现：模型调用工具后才会发 question.required */
async function waitFor(predicate, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const hit = runtime.log(taskId).find((frame) => predicate(frame.event));
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 100));
  }
  return undefined;
}

const questionFrame = await waitFor((event) => event.type === 'question.required');
ok('任务发出 question.required 事件', Boolean(questionFrame), questionFrame ? '' : '等不到事件');
const questionEvent = questionFrame?.event;
ok('事件里带上了题目与选项', Boolean(questionEvent && questionEvent.type === 'question.required' && questionEvent.questions.length === 1),
  JSON.stringify(questionEvent).slice(0, 120));
const questionId = questionEvent?.questions?.[0]?.id ?? '';
ok('题目带唯一 id（界面靠它回填答案）', Boolean(questionId), questionId);

const paused = runtime.log(taskId).some((frame) => frame.event.type === 'task.paused');
ok('任务同时发了 paused（界面据此显示等待回答）', paused);

console.log('\n[2] 回填答案 → 任务放行');
const answered = runtime.answerQuestion(questionId, '动画演示');
ok('回填答案成功', answered === true);
ok('未知题号回填被拒', runtime.answerQuestion('q-not-exist', 'x') === false);

const doneFrame = await waitFor((event) => event.type === 'task.completed' || event.type === 'task.failed');
ok('任务在拿到答案后跑完', Boolean(doneFrame), doneFrame?.event.type);
ok('任务成功收尾', doneFrame?.event.type === 'task.completed', doneFrame?.event.type);

console.log('\n[3] 工具在核心集里（模型能直接调到，不用先 ToolSearch）');
const core = runtime.tools('study').map((t) => t.name);
ok('注册表里有 AskUserQuestion', core.includes('AskUserQuestion'));
const { createToolRegistry } = await import('../agent-runtime/src/tools/registry.ts');
const studyCore = createToolRegistry().coreSpecs('study', new Set()).map((t) => t.name);
ok('助学核心集里就有 AskUserQuestion', studyCore.includes('AskUserQuestion'), studyCore.join(','));

try { rmSync(tmp, { recursive: true, force: true }); } catch { /* noop */ }
console.log('\n结果：' + (fail ? '✗ 失败 ' + fail + ' 项' : '✓ 全部通过') + '（通过 ' + pass + ' 项）');
if (fail) process.exit(1);
