/**
 * Harness v2 核心能力验证：
 *  1. OpenAI 兼容协议原生 tool_calls / tool_call_id 序列化（不再降级成 user）；
 *  2. 领域核心工具收敛（coreSpecs <= 22 个，ToolSearch 动态解锁延迟工具）；
 *  3. 五层上下文压缩（长输出落盘 + 超预算摘要 + 3 次连续失败熔断）；
 *  4. Hooks 门禁（学生端阻断 desktop/outbound、Stop 拦截未通过验真产物）。
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serializeMessages } from '../agent-runtime/src/models/openai-compat.ts';
import { createToolRegistry } from '../agent-runtime/src/tools/registry.ts';
import { FailureBreaker, compactHistory, offloadToolOutput } from '../agent-runtime/src/core/compaction.ts';
import { runPostToolHook, runPreToolHook, runStopHook } from '../agent-runtime/src/core/hooks.ts';

let pass = 0;
const fails = [];
function ok(cond, name) {
  if (cond) pass += 1;
  else fails.push(name);
}

// 1. 原生协议序列化
const wire = serializeMessages([
  { role: 'assistant', content: '', toolCalls: [{ id: 'tc-1', name: 'kb.search', args: { query: 'Python' } }] },
  { role: 'tool', name: 'kb.search', toolCallId: 'tc-1', content: '命中 2 条' },
]);
ok(wire[0].role === 'assistant' && Array.isArray(wire[0].tool_calls) && wire[0].tool_calls[0].id === 'tc-1', '保留 assistant.tool_calls');
ok(wire[1].role === 'tool' && wire[1].tool_call_id === 'tc-1', '保留 role=tool 与 tool_call_id');

// 2. 核心工具收敛 + ToolSearch 动态解锁
const reg = createToolRegistry();
const unlocked = new Set();
const teachingCore = reg.coreSpecs('teaching', unlocked);
const studyCore = reg.coreSpecs('study', unlocked);
ok(teachingCore.length >= 10 && teachingCore.length <= 20, '教学核心工具收敛为 ' + teachingCore.length + ' 个');
ok(studyCore.length >= 8 && studyCore.length <= 16, '学习核心工具收敛为 ' + studyCore.length + ' 个');
ok(!studyCore.some((t) => t.name === 'Bash' || t.name.startsWith('computer.')), '学习默认核心集不含 Bash/computer');

const tmp = mkdtempSync(join(tmpdir(), 'harness-v2-'));
const ctx = {
  taskId: 't-test',
  workspace: { root: tmp, artifacts: tmp, uploads: tmp, tasks: tmp, data: tmp },
  sandbox: { paths: { root: tmp, artifacts: tmp, uploads: tmp, tasks: tmp, data: tmp }, mode: 'workspace-write', resolveWrite: (p) => join(tmp, p), resolveRead: (p) => join(tmp, p) },
  platform: 'teaching',
  user: { id: 'u1', name: '张老师', role: 'teacher' },
  kbBaseIds: [],
  sessionApprovals: new Set(),
  unlockedTools: unlocked,
};
await reg.run('ToolSearch', { query: 'Bash' }, ctx);
ok(unlocked.has('Bash') && reg.coreSpecs('teaching', unlocked).some((t) => t.name === 'Bash'), 'ToolSearch 自动解锁延迟工具');

// 3. 五层压缩与熔断
const longText = 'A'.repeat(2200);
const offloaded = offloadToolOutput(tmp, 't-test', 1, longText);
ok(offloaded.includes('已落盘至') && offloaded.length < 1200, '超长工具输出自动落盘');
const bigHistory = Array.from({ length: 12 }, (_, i) => ({ role: 'user', content: '历史消息 ' + i + ' ' + '字'.repeat(300) }));
const compacted = compactHistory(bigHistory, 1000, ['任务：备课']);
ok(compacted.compacted && compacted.afterTokens < compacted.beforeTokens, '超预算自动触发上下文压缩');
const breaker = new FailureBreaker(3);
ok(!breaker.record('web.fetch', false) && !breaker.record('web.fetch', false) && breaker.record('web.fetch', false), '连续 3 次报错触发熔断');

// 4. Hooks 门禁
const studentBlocked = runPreToolHook('computer.execute', {}, { ...ctx, user: { id: 's1', name: '学生', role: 'student' } });
ok(!studentBlocked.ok, 'PreToolUse 阻断学生端调用桌面控制');
const badHtml = join(tmp, 'bad.html');
writeFileSync(badHtml, '<div>broken</div>', 'utf8');
const postVerdict = await runPostToolHook('page.build', {
  ok: true, digest: 'ok', data: { path: badHtml },
  artifact: { id: 'a1', type: 'courseware', title: '测试', version: 1, status: 'ready' },
});
ok(!postVerdict.ok && postVerdict.needsRevision, 'PostToolUse 拦截缺少 DOCTYPE/过短的 HTML');
ok(!runStopHook([{ id: 'a1', type: 'courseware', title: '测试', version: 1, status: 'needs_revision' }]).ok, 'Stop Hook 拦截未过审产物');

rmSync(tmp, { recursive: true, force: true });
if (fails.length) {
  console.error('✗ Harness v2 失败：' + fails.join('；'));
  process.exit(1);
}
console.warn('✓ Harness v2 全部通过（' + pass + '/' + pass + '）');
