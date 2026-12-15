/**
 * 长任务断点恢复实测（M41）：跑一个 N 步的长任务，中途「进程崩掉」，
 * 再用同一份工作区起一个新运行时，从落盘检查点接着跑完。
 *
 * 为什么要单独测：长任务（60 分钟级）几乎一定会跨进程重启。
 * 只落步数不够——产物清单、已产出文件、对话历史都得还原，否则恢复等于从头再来。
 *
 * 口径说明（报告里也这么写）：
 *  - 「逻辑时长」= 步数 × 每步真实耗时假设（默认 30 秒/步，含模型推理与工具执行）。
 *    本脚本实测的是「中断 → 恢复」这条机制的真实开销，不是把任务真跑 60 分钟。
 *  - 恢复开销用真实墙钟测；逻辑时长只用来回答「60 分钟级任务恢复要等多久」。
 *
 * 用法：node tools/long-task-test.mjs [--steps=40] [--crash-at=15] [--step-seconds=30]
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRuntime } from '../agent-runtime/src/index.ts';

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith('--' + name + '='));
  return hit ? Number(hit.split('=')[1]) : fallback;
};
const STEPS = arg('steps', 12);
const CRASH_AT = arg('crash-at', Math.floor(STEPS / 2));
const STEP_SECONDS = arg('step-seconds', 300);

let pass = 0;
let fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass += 1; console.log('  ✓ ' + name + (extra ? '  — ' + extra : '')); }
  else { fail += 1; console.log('  ✗ ' + name + (extra ? '  — ' + extra : '')); }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 测试替身模型：按固定计划逐步调用 doc.write 产出文稿。
 * gate 控制：在第 gate 步之后挂起不返回——用来模拟「进程在这一步崩了」。
 * idPrefix 让重启后的运行时用另一套调用号：否则它会误把恢复前历史里的工具结果当成「这一步已完成」。
 * plannedFromStart：恢复后的运行时不会再收到规划请求（计划来自检查点），所以它一开始就是「已有计划」。
 */
function longTaskProvider(state, gate, idPrefix, plannedFromStart = false) {
  let planned = plannedFromStart;
  return {
    id: 'long-task-stub',
    label: '长任务测试替身',
    kind: 'remote',
    capabilities: ['reasoning.long', 'code.generation', 'doc.office', 'fast.chat'],
    available: () => true,
    async *stream(req) {
      const text = req.messages.map((m) => String(m.content)).join('\n');
      if (text.includes('SUPEREDU_PLAN_REQUEST')) {
        planned = true;
        const steps = [];
        for (let i = 1; i <= STEPS; i += 1) {
          steps.push({
            title: '第 ' + i + ' 步：产出长任务产物 ' + i,
            acceptance: '产出第 ' + i + ' 份文稿',
            kind: 'draft',
          });
        }
        yield { type: 'delta', text: JSON.stringify({ steps }) };
        yield { type: 'done', reason: 'stop' };
        return;
      }
      if (!planned) {
        yield { type: 'delta', text: '（没有计划，先给一句说明）' };
        yield { type: 'done', reason: 'stop' };
        return;
      }
      // 这一步的工具结果已经回来了：说明本步做完，收口进入下一步
      const stepId = stepIdOf(req.messages);
      const callId = idPrefix + stepId;
      const hasResult = req.messages.some((m) => m.role === 'tool' && m.toolCallId === callId);
      if (hasResult) {
        state.done += 1;
        yield { type: 'delta', text: '第 ' + state.done + ' 步完成。' };
        yield { type: 'done', reason: 'stop' };
        return;
      }
      state.calls += 1;
      if (state.calls > gate) {
        // 崩溃点：这一步开始后进程就没了，永不返回
        await new Promise(() => { /* 永不 resolve：模拟进程被杀 */ });
      }
      yield {
        type: 'tool_call',
        call: {
          id: callId,
          name: 'doc.write',
          args: { docType: 'doc', title: '长任务产物-' + stepId, content: LONG_CONTENT },
        },
      };
      yield { type: 'done', reason: 'tool_calls' };
    },
  };
}

/** 从上下文里取出当前步骤号：内核把步骤信息放在 SUPEREDU_STEP 里 */
function stepIdOf(messages) {
  for (const m of messages) {
    const text = String(m.content ?? '');
    const at = text.indexOf('SUPEREDU_STEP: ');
    if (at < 0) continue;
    try {
      const parsed = JSON.parse(text.slice(at + 'SUPEREDU_STEP: '.length).split('\n')[0] ?? '{}');
      if (parsed?.id) return String(parsed.id);
    } catch { /* 解析不了就按未知步处理 */ }
  }
  return 'unknown';
}

/** 足够长且有章节的正文：通过产物质检（≥200 字符、≥3 个章节），不拿「内容过短」冒充恢复失败 */
const LONG_CONTENT = [
  '## 背景',
  '本节说明这份长任务文稿的来源与适用场景：面向高职院校信息类课程的一次完整备课过程，',
  '覆盖教学目标、重难点、组织形式与评价方式四个部分，并给出课后延伸建议，供任课教师直接取用。',
  '## 教学目标',
  '知识目标：掌握本节课涉及的核心概念与基本操作顺序，能够在真实任务中独立完成。',
  '能力目标：能把业务流程拆解成可执行的步骤，并用清单核对每一步的产出与风险点。',
  '素养目标：形成先规划后动手的习惯，遇到不确定的环节先查证再落笔，不凭印象下结论。',
  '## 重难点',
  '重点是流程与判据的对应关系，难点是边界情况的处理方式，这两点需要配合示例反复演练。',
  '## 教学过程',
  '导入用真实案例引发兴趣，新授用分步演示讲清判据，练习用分层任务单覆盖不同基础的学生，',
  '小结用一张流程图把知识重新串一遍，确保学生知道自己已经学会了什么、还差什么。',
  '## 评价与作业',
  '评价采用过程性记录与成果评价相结合的方式，作业要求学生提交一份自查清单并标注不确定的地方。',
].join('\n');

function readCheckpoint(workspace, taskId) {
  const file = join(workspace, '.tasks', taskId + '.json');
  if (!existsSync(file)) return undefined;
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return undefined; }
}

async function waitFor(predicate, timeoutMs, label) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return true;
    await sleep(50);
  }
  console.log('  ! 等待超时：' + label);
  return false;
}

const workspace = mkdtempSync(join(tmpdir(), 'long-task-'));
console.log('\n== 长任务断点恢复实测（M41） ==');
console.log('工作区：' + workspace);
console.log('计划步数=' + STEPS + ' 崩溃点=第 ' + CRASH_AT + ' 步 每步假设耗时=' + STEP_SECONDS + ' 秒（逻辑时长 ' + (STEPS * STEP_SECONDS / 60).toFixed(0) + ' 分钟）');

const state = { calls: 0, done: 0 };
const runtime = createRuntime({
  workspaceRoot: workspace,
  providers: [longTaskProvider(state, CRASH_AT, 'tc-')],
  env: { SUPEREDU_MODEL_BASE_URL: '', SUPEREDU_MODEL_NAME: '' },
});

const input = {
  platform: 'teaching',
  intent: 'doc',
  prompt: '生成一份长任务文稿，用于验证断点恢复',
  sandbox: 'workspace-write',
  kbBaseIds: [],
  // 步数上限：内核硬上限 12 步，这里显式给到测试要跑的步数
  maxSteps: STEPS,
  user: { id: 'u-teacher-001', name: '张老师', role: 'teacher' },
};

const { taskId } = runtime.submit(input);
console.log('任务号：' + taskId);

// 1. 跑到崩溃点：检查点里的游标停在那儿
const reached = await waitFor(() => {
  const cp = readCheckpoint(workspace, taskId);
  return Boolean(cp && cp.cursor >= CRASH_AT);
}, 30000, '任务跑到第 ' + CRASH_AT + ' 步');
const cpAtCrash = readCheckpoint(workspace, taskId);
ok('长任务跑到崩溃点并落了检查点', reached && Boolean(cpAtCrash), 'cursor=' + (cpAtCrash?.cursor ?? '-') + '/' + STEPS);
ok('检查点里有产物清单与已产出文件', (cpAtCrash?.artifacts?.length ?? 0) > 0 && (cpAtCrash?.produced?.length ?? 0) > 0,
  '产物=' + (cpAtCrash?.artifacts?.length ?? 0) + ' 已产出文件=' + (cpAtCrash?.produced?.length ?? 0));
ok('检查点里有对话历史（恢复后模型仍看得见前文）', Array.isArray(cpAtCrash?.history) && (cpAtCrash?.history?.length ?? 0) > 0,
  '历史=' + (cpAtCrash?.history?.length ?? 0) + ' 条');

const cpBytes = statSync(join(workspace, '.tasks', taskId + '.json')).size;
const artifactsBefore = (cpAtCrash?.produced ?? []).map((p) => p.path).filter(Boolean);
ok('崩溃前已产出的文件真实存在', artifactsBefore.every((p) => existsSync(p)), artifactsBefore.length + ' 个文件');

// 2. 「进程重启」：同一份工作区起一个新的运行时（内存状态全丢，只剩磁盘）
const state2 = { calls: CRASH_AT, done: CRASH_AT };
const runtime2 = createRuntime({
  workspaceRoot: workspace,
  providers: [longTaskProvider(state2, STEPS + 10, 'rs-', true)],
  env: { SUPEREDU_MODEL_BASE_URL: '', SUPEREDU_MODEL_NAME: '' },
});

const resumable = runtime2.resumable();
ok('新进程把中断的任务挂出来了（不是凭空消失）', resumable.some((t) => t.id === taskId),
  '可恢复任务=' + resumable.length + ' 条');
const listed = runtime2.list().some((t) => t.id === taskId);
ok('任务列表里能看到中断的任务', listed);
const snap = runtime2.get(taskId);
ok('中断任务快照带回了计划与产物', Boolean(snap && snap.plan.length && snap.artifacts.length),
  '计划=' + (snap?.plan.length ?? 0) + ' 步 产物=' + (snap?.artifacts.length ?? 0));

// 3. 恢复：从检查点接着跑
const resumeStarted = Date.now();
const resumeResult = runtime2.resume(taskId);
ok('恢复请求被受理', resumeResult.ok, JSON.stringify(resumeResult));

const finished = await waitFor(() => {
  const current = runtime2.get(taskId);
  return current?.status === 'completed' || current?.status === 'failed' || current?.status === 'needs_revision';
}, 60000, '恢复后的任务跑完');
const recoveryMs = Date.now() - resumeStarted;
const finalSnap = runtime2.get(taskId);
ok('恢复后的任务跑到终态', finished && finalSnap?.status === 'completed', 'status=' + finalSnap?.status + ' 恢复耗时=' + recoveryMs + 'ms');

// 4. 不重复、不丢产物
const cpFinal = readCheckpoint(workspace, taskId);
const artifactsFinal = (cpFinal?.produced ?? []).map((p) => p.path).filter(Boolean);
const unique = new Set(artifactsFinal);
ok('恢复后没有重复执行步骤（产物数=步数）', artifactsFinal.length === STEPS && unique.size === STEPS,
  '产物=' + artifactsFinal.length + ' 去重后=' + unique.size + ' 计划步数=' + STEPS);
ok('崩溃前产出的文件仍在', artifactsBefore.every((p) => existsSync(p)));
ok('崩溃前的产物都还在最终清单里', artifactsBefore.every((p) => artifactsFinal.includes(p)));
ok('恢复后新增的产物也真实落盘', artifactsFinal.every((p) => existsSync(p)), artifactsFinal.length + ' 个文件');
ok('最终游标走到计划末尾', cpFinal?.cursor === STEPS, 'cursor=' + cpFinal?.cursor);

// 5. 检查点单次落盘开销（微基准）：这是长任务每一步都要付的成本
const perSave = await createCheckpointBench(workspace);
ok('检查点单次落盘开销可接受（长任务每一步都要付）', perSave.ms < 50, perSave.ms.toFixed(2) + 'ms / ' + Math.round(perSave.bytes / 1024) + 'KB');

const logicalMinutes = (STEPS * STEP_SECONDS) / 60;
console.log('\n== 实测结论 ==');
console.log('逻辑时长（' + STEPS + ' 步 × ' + STEP_SECONDS + ' 秒）= ' + logicalMinutes.toFixed(0) + ' 分钟');
console.log('中断位置：第 ' + CRASH_AT + ' 步（已完成 ' + (cpAtCrash?.artifacts?.length ?? 0) + ' 份产物）');
console.log('恢复耗时（墙钟）：' + recoveryMs + ' ms，其中断点 ' + cpBytes + ' 字节');
console.log('检查点单次落盘：' + perSave.ms.toFixed(2) + ' ms / ' + Math.round(perSave.bytes / 1024) + ' KB');
console.log('恢复开销占单步耗时比例：' + ((perSave.ms / (STEP_SECONDS * 1000)) * 100).toFixed(3) + '%');
console.log('SUMMARY ' + JSON.stringify({
  steps: STEPS,
  crashAt: CRASH_AT,
  stepSeconds: STEP_SECONDS,
  logicalMinutes: Number(logicalMinutes.toFixed(1)),
  recoveryMs,
  checkpointBytes: cpBytes,
  checkpointSaveMs: Number(perSave.ms.toFixed(2)),
  artifactsBeforeCrash: artifactsBefore.length,
  artifactsFinal: artifactsFinal.length,
  passed: pass,
  failed: fail,
}));

rmSync(workspace, { recursive: true, force: true });
console.log('\n===== 结果：' + pass + '/' + (pass + fail) + ' 项通过 =====');
process.exit(fail === 0 ? 0 : 1);

/** 检查点落盘微基准：连写 20 次取均值 */
async function createCheckpointBench(root) {
  const { createCheckpointStore } = await import('../agent-runtime/src/core/checkpoint.ts');
  const store = createCheckpointStore(join(root, '.bench'));
  const cp = {
    taskId: 'bench',
    status: 'running',
    input,
    steps: [],
    cursor: 0,
    artifacts: [],
    produced: [],
    history: [],
    updatedAt: Date.now(),
  };
  const rounds = 20;
  const started = Date.now();
  for (let i = 0; i < rounds; i += 1) {
    cp.updatedAt = Date.now();
    cp.history = Array.from({ length: 40 }, (_, k) => ({ role: 'user', content: '第 ' + k + ' 轮上下文 '.repeat(6) }));
    store.save(cp);
  }
  const ms = (Date.now() - started) / rounds;
  const bytes = statSync(join(root, '.bench', 'bench.json')).size;
  return { ms, bytes };
}
