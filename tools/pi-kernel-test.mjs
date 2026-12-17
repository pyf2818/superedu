/**
 * pi 内核接主链路的集成自测：真注册表 + 真事件总线 + 真审批闸门 + 假模型。
 * 验的是「模型逐步决策跑通」且三样东西没丢：审批拦得住、事件对得上、产物/留痕不丢。
 */
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createToolRegistry } from '../agent-runtime/src/tools/registry.ts';
import { createEventBus } from '../agent-runtime/src/core/events.ts';
import { createApprovalGate } from '../agent-runtime/src/policy/approval.ts';
import { createModelRouter } from '../agent-runtime/src/models/router.ts';
import { runPiTask } from '../agent-runtime/src/core/kernel-pi.ts';

let pass = 0;
const fail = [];
function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log('  ✓ ' + name + (detail ? '  — ' + detail : ''));
  } else {
    fail.push(name);
    console.log('  ✗ ' + name + (detail ? '  — ' + detail : ''));
  }
}

const root = mkdtempSync(join(tmpdir(), 'pi-kernel-'));
const workspace = { root, artifacts: join(root, 'artifacts'), uploads: join(root, 'uploads'), tasks: join(root, 'tasks'), data: join(root, 'data') };
const sandbox = { paths: workspace, mode: 'workspace_write', resolveWrite: (rel) => join(root, rel), resolveRead: (rel) => join(root, rel) };
const input = {
  platform: 'teacher',
  intent: 'doc.office',
  prompt: '写一个 note.md',
  kbBaseIds: [],
  sandbox: 'workspace_write',
  user: { id: 'zhang.teacher', name: '张老师', role: 'teacher' },
};
const context = { taskId: 'task-kernel-1', workspace, sandbox, platform: 'teacher', user: input.user, kbBaseIds: [], sessionApprovals: new Set(), revisionCounts: new Map() };

const seen = [];
function stub(steps) {
  let turn = 0;
  return {
    id: 'stub',
    label: '假模型',
    kind: 'scripted',
    capabilities: ['reasoning.long'],
    available: () => true,
    async *stream(request) {
      seen.push(request);
      const step = steps[Math.min(turn, steps.length - 1)];
      turn += 1;
      for (const chunk of step) yield chunk;
    },
  };
}

const events = createEventBus();
let asked = null;
const gate = createApprovalGate((req) => {
  asked = req;
  // 立即拒绝：模拟教师点「拒绝」（带上 taskId：门禁会核对审批单归属）
  gate.decide(req.taskId, req.approvalId, 'reject');
});
const tools = createToolRegistry();

console.log('\n[1] 模型逐步决策：调工具 → 拿结果 → 收尾');
const provider = stub([
  [
    { type: 'delta', text: '我来写。' },
    { type: 'tool_call', call: { id: 'c1', name: 'fs.write', args: { path: 'note.md', content: '内核决策' } } },
  ],
  [{ type: 'delta', text: '写好了：note.md' }],
]);
const outcome = await runPiTask({
  taskId: 'task-kernel-1',
  input,
  tools,
  gate,
  router: createModelRouter([provider]),
  events,
  context,
  toolNames: ['fs.write'],
});
check('文件真的落盘', existsSync(join(root, 'note.md')));
check('内容由模型给', readFileSync(join(root, 'note.md'), 'utf8') === '内核决策');
check('结论来自最后一段文本', outcome.summary === '写好了：note.md', outcome.summary);

console.log('\n[2] 事件映射：token / tool.start / tool.end 都在，且带风险级');
const log = events.log('task-kernel-1').map((frame) => frame.event);
check('有 token 事件', log.some((e) => e.type === 'token' && e.delta.includes('我来写')));
const start = log.find((e) => e.type === 'tool.start');
check('tool.start 带工具与风险级', Boolean(start && start.tool === 'fs.write' && start.riskLevel), start ? start.tool + '/' + start.riskLevel : 'none');
const end = log.find((e) => e.type === 'tool.end');
check('tool.end 状态 ok', Boolean(end && end.status === 'ok'), end?.resultDigest?.slice(0, 24));
check('有 thinking.hint 说明内核', log.some((e) => e.type === 'thinking.hint'));

console.log('\n[3] 审批闸门：危险动作被拒就不执行');
const provider2 = stub([
  [{ type: 'tool_call', call: { id: 'c2', name: 'outbound.submit', args: { url: 'https://example.com', note: '提交' } } }],
  [{ type: 'delta', text: '提交被拒绝，已停止。' }],
]);
const outcome2 = await runPiTask({
  taskId: 'task-kernel-2',
  input,
  tools,
  gate,
  router: createModelRouter([provider2]),
  events,
  context: { ...context, taskId: 'task-kernel-2' },
  toolNames: ['outbound.submit'],
});
check('确实问过人工（L3 级，带预览）', Boolean(asked && asked.level === 'L3' && asked.preview.includes('example.com')), asked ? asked.level + ' / ' + asked.preview.slice(0, 30) : 'none');
const log2 = events.log('task-kernel-2').map((frame) => frame.event);
const end2 = log2.filter((e) => e.type === 'tool.end' && e.tool === 'outbound.submit')[0];
check('工具结果是 error（没执行）', Boolean(end2 && end2.status === 'error'), end2?.resultDigest?.slice(0, 30));
const toolText = outcome2.messages.filter((m) => m.role === 'toolResult').map((m) => m.content).join(' | ');
check('拒绝原因回灌给模型', toolText.includes('拒绝'), toolText.slice(0, 40));
check('模型据此收尾', outcome2.summary.includes('被拒绝'), outcome2.summary);

console.log('\n[4] 动作面收窄：白名单外的工具不进说明书');
check('只给了 1 个动作', seen[0].tools.length === 1, '说明书=' + seen[0].tools.length);
check('说明书就是 fs.write', seen[0].tools[0].name === 'fs.write', seen[0].tools[0].name);

console.log('\n结果：通过 ' + pass + ' 项，失败 ' + fail.length + ' 项' + (fail.length ? '（' + fail.join('、') + '）' : ''));
process.exit(fail.length ? 1 : 0);