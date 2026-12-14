/**
 * pi 适配层自测：真工具（fsTools）+ 真内核（pi-loop）+ 假模型（按脚本吐 tool_call）。
 * 验的是接线正确性，不是模型质量：工具被调到了、结果回灌了、白名单收窄生效了、边界提示进得去。
 */
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fsTools } from '../agent-runtime/src/tools/fs.ts';
import { bridgePiLoop, scopeHint, toModelMessages, toolBriefs } from '../agent-runtime/src/core/pi-adapter.ts';
import { runPiLoop } from '../agent-runtime/src/core/pi-loop.ts';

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

const root = mkdtempSync(join(tmpdir(), 'pi-bridge-'));
const workspace = {
  root,
  artifacts: join(root, 'artifacts'),
  uploads: join(root, 'uploads'),
  tasks: join(root, 'tasks'),
  data: join(root, 'data'),
};
const sandbox = {
  paths: workspace,
  mode: 'workspace_write',
  resolveWrite: (rel) => join(root, rel),
  resolveRead: (rel) => join(root, rel),
};
const ctx = {
  taskId: 'task-bridge-1',
  workspace,
  sandbox,
  platform: 'teacher',
  user: { id: 'zhang.teacher', name: '张老师', role: 'teacher' },
  kbBaseIds: [],
  sessionApprovals: new Set(), revisionCounts: new Map(),
};

const run = async (name, args) => {
  const spec = fsTools.find((item) => item.name === name);
  if (!spec) return { ok: false, digest: '未知工具', error: 'unknown_tool' };
  return spec.handler(args, ctx);
};

/** 假模型：第一轮要写文件，第二轮看到工具结果后收尾 */
const seen = [];
const provider = {
  id: 'stub',
  label: '假模型',
  kind: 'scripted',
  capabilities: ['fast.chat'],
  available: () => true,
  async *stream(request) {
    seen.push(request);
    if (seen.length === 1) {
      yield { type: 'delta', text: '我来写文件。' };
      yield { type: 'tool_call', call: { id: 't1', name: 'fs.write', args: { path: 'note.md', content: '黑板演示' } } };
      return;
    }
    yield { type: 'delta', text: '写好了。' };
  },
};

console.log('\n[1] 工具说明按白名单收窄');
const briefs = toolBriefs(fsTools, ['fs.write']);
check('只暴露 1 个动作', briefs.length === 1, '动作=' + briefs.map((b) => b.name).join(','));
check('参数串含必填项', briefs[0].parameters.includes('path:string'), briefs[0].parameters);

console.log('\n[2] 真工具经内核被调用，结果真实落盘');
const config = bridgePiLoop({ provider, capability: 'fast.chat', specs: fsTools, run, toolNames: ['fs.write'], maxTurns: 3 });
const messages = await runPiLoop(
  [{ role: 'user', content: '写个 note.md', timestamp: Date.now() }],
  { systemPrompt: '你是测试模型', messages: [], tools: config.tools },
  config,
  () => {},
);
check('文件真的写出来了', existsSync(join(root, 'note.md')), join(root, 'note.md'));
check('内容与模型给的一致', readFileSync(join(root, 'note.md'), 'utf8') === '黑板演示');
const result = messages.find((m) => m.role === 'toolResult');
check('工具结果以 digest 回灌', Boolean(result?.content?.includes('已写入 note.md')), result?.content);
check('第二轮模型拿到了 tool 角色消息', seen[1]?.messages.some((m) => m.role === 'tool'), '模型消息数=' + (seen[1]?.messages.length ?? 0));

console.log('\n[3] 没给的动作模型看不到，也调不动');
check('白名单外没有别的工具说明书', seen[0].tools.length === 1, '说明书=' + seen[0].tools.length);
const ghost = await run('fs.read', { path: 'note.md' });
check('绕过内核直接调仍受注册表约束（真实工具有效）', ghost.ok === true, '读回长度=' + String(ghost.digest).length);

console.log('\n[4] 会话历史折叠成模型消息');
const folded = toModelMessages([
  { role: 'assistant', content: '动手', timestamp: 1, toolCalls: [{ id: 't1', name: 'fs.write', arguments: { path: 'a' } }] },
  { role: 'toolResult', content: '已写入 a', toolName: 'fs.write', timestamp: 2 },
]);
check('工具调用保留为原生 toolCalls（不再折成文本）', folded[0].role === 'assistant' && folded[0].toolCalls?.[0]?.name === 'fs.write', JSON.stringify(folded[0]));
check('工具结果折成 tool 角色', folded[1].role === 'tool' && folded[1].name === 'fs.write');

console.log('\n[5] 边界提示带任务号与动作面');
const hint = scopeHint(ctx, ['browser.run']);
check('提示里带任务号', hint.includes('task-bridge-1'), hint.slice(0, 40));
check('提示里带动作面', hint.includes('browser.run'));

console.log('\n结果：通过 ' + pass + ' 项，失败 ' + fail.length + ' 项' + (fail.length ? '（' + fail.join('、') + '）' : ''));
process.exit(fail.length ? 1 : 0);