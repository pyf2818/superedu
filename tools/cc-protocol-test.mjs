/**
 * 42 个 Claude Code 对齐工具的自测：协议契约（schema/标记/别名） + 真实执行 + 与旧内核的适配。
 * 运行：node tools/cc-protocol-test.mjs
 */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import {
  ALL_TOOLS, getTools, assembleToolPool, filterToolsByDenyRules, runProtocolTool,
  createProtocolContext, protocolDescriptor, protocolSpecs, registerProtocolTools,
} from '../agent-runtime/src/protocol/index.ts';
import { findToolByName } from '../agent-runtime/src/protocol/types.ts';
import { createMcpTool, createMcpAuthTool } from '../agent-runtime/src/protocol/tools/mcp.ts';

let pass = 0;
const fails = [];
function ok(cond, name) {
  if (cond) pass += 1;
  else fails.push(name);
}
async function run(ctx, name, args) {
  const out = await runProtocolTool(name, args, ctx);
  return out.data;
}
async function failure(ctx, name, args) {
  try {
    await runProtocolTool(name, args, ctx);
    return null;
  } catch (err) {
    return err;
  }
}

const EXPECTED = [
  'Read', 'Write', 'Edit', 'Glob', 'Grep', 'NotebookEdit', 'Bash', 'PowerShell', 'Sleep', 'REPL',
  'WebFetch', 'WebSearch', 'TodoWrite', 'TaskCreate', 'TaskGet', 'TaskUpdate', 'TaskList',
  'TaskOutput', 'TaskStop', 'Agent', 'Skill', 'SendMessage', 'TeamCreate', 'TeamDelete',
  'SendUserMessage', 'AskUserQuestion', 'EnterPlanMode', 'ExitPlanMode', 'Config', 'StructuredOutput',
  'ToolSearch', 'EnterWorktree', 'ExitWorktree', 'CronCreate', 'CronDelete', 'CronList',
  'RemoteTrigger', 'ListMcpResourcesTool', 'ReadMcpResourceTool', 'LSP', 'mcp__server__tool', 'mcp__server__authenticate',
];

const root = mkdtempSync(join(tmpdir(), 'ccproto-'));
mkdirSync(join(root, 'src'), { recursive: true });
writeFileSync(join(root, 'src', 'a.md'), '# 文档\n第一行\n第二行\n第三行\n', 'utf8');
writeFileSync(join(root, 'src', 'b.txt'), 'alpha\nbeta\n', 'utf8');

const server = createServer((req, res) => {
  if (req.url === '/page') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<html><title>测试页</title><body><h1>标题</h1><p>正文内容</p></body></html>');
    return;
  }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: true, path: req.url }));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;

const deps = {
  runSubagent: async (req) => ({ agentId: 'sub-1', status: 'completed', result: '子智能体处理：' + req.prompt }),
  skills: [{ name: 'file-search', description: '检索文件', dir: 'skills/file-search', body: '# file-search 用法' }],
  ask: async (questions) => Object.fromEntries(questions.map((q) => [q.question, q.options[0].label])),
  search: async ({ query }) => [{ title: '结果-' + query, url: 'https://example.com/a' }],
  mcp: {
    listResources: async (s) => [{ uri: 'mcp://files/a', name: 'a.txt', server: s ?? 'files' }],
    readResource: async (s, uri) => [{ uri, text: '资源正文' }],
    listServers: async () => ['files'],
    callTool: async (s, t) => 'called:' + s + '/' + t,
    authUrl: async () => 'https://auth.example.com/x',
  },
  lsp: { request: async () => ({ text: 'definition: a.md:1', resultCount: 1 }) },
  triggers: { baseUrl: base },
};
const ctx = createProtocolContext({ workspaceRoot: root, deps });

// ---------- 一、协议契约 ----------
ok(ALL_TOOLS.length === 42, '工具总数应为 42，实际 ' + ALL_TOOLS.length);
ok(EXPECTED.every((n) => findToolByName(ALL_TOOLS, n)), '42 个期望工具名都应存在');
for (const tool of ALL_TOOLS) {
  ok(tool.searchHint.trim().length > 3, tool.name + ' 缺 searchHint');
  ok(tool.inputSchema.type === 'object', tool.name + ' inputSchema 应为 object');
  ok(typeof tool.call === 'function', tool.name + ' 缺 call');
  ok(tool.maxResultSizeChars > 0, tool.name + ' maxResultSizeChars 非法');
}
const schemaOf = (n) => findToolByName(ALL_TOOLS, n).inputSchema;
ok((schemaOf('Read').required ?? []).includes('file_path'), 'Read 必填 file_path');
ok((schemaOf('Edit').required ?? []).join(',') === 'file_path,old_string,new_string', 'Edit 必填三件套');
ok(Object.keys(schemaOf('Bash').properties).includes('dangerouslyDisableSandbox'), 'Bash 保留沙箱开关');
ok(Object.keys(schemaOf('Bash').properties).includes('run_in_background'), 'Bash 保留后台参数');
ok(Object.keys(schemaOf('Agent').properties).includes('isolation'), 'Agent 保留 isolation');
ok(schemaOf('Agent').properties.model.enum.join(',') === 'sonnet,opus,haiku', 'Agent 模型枚举对齐');
ok(schemaOf('Grep').properties.output_mode.enum.length === 3, 'Grep 三种输出模式');
ok(schemaOf('TodoWrite').properties.todos.type === 'array', 'TodoWrite 接收列表');
ok(schemaOf('AskUserQuestion').properties.questions.maxItems === 4, 'AskUserQuestion 最多 4 问');
ok((schemaOf('TaskUpdate').properties.status.enum ?? []).includes('deleted'), 'TaskUpdate 支持删除状态');
ok(Object.keys(schemaOf('EnterWorktree').properties).includes('name'), 'EnterWorktree 支持命名');
ok(findToolByName(ALL_TOOLS, 'TaskOutput').aliases.includes('BashOutputTool'), 'TaskOutput 保留旧别名');
ok(findToolByName(ALL_TOOLS, 'TaskStop').aliases.includes('KillShell'), 'TaskStop 保留 KillShell');
ok(findToolByName(ALL_TOOLS, 'Read').isReadOnly({}), 'Read 只读');
ok(!findToolByName(ALL_TOOLS, 'Write').isReadOnly({}), 'Write 非只读');
ok(findToolByName(ALL_TOOLS, 'Read').isConcurrencySafe({}), 'Read 并发安全');
ok(!findToolByName(ALL_TOOLS, 'Bash').isConcurrencySafe({}), 'Bash 非并发安全');
ok(protocolDescriptor().split('\n').length === 42, 'descriptor 覆盖 42 条');

// ---------- 二、文件类 ----------
ok((await failure(ctx, 'Read', {})).code === 'invalid_input', 'Read 缺参应报 invalid_input');
await run(ctx, 'Write', { file_path: 'src/c.txt', content: 'one\ntwo\nthree\n' });
const readBack = await run(ctx, 'Read', { file_path: 'src/c.txt' });
ok(readBack.type === 'text' && readBack.file.content.includes('two'), 'Write→Read 闭环');
ok(readBack.file.totalLines === 3 && readBack.file.numLines === 3, 'Read 行数统计正确');
const sliced = await run(ctx, 'Read', { file_path: 'src/c.txt', offset: 1, limit: 1 });
ok(sliced.file.startLine === 2 && sliced.file.content === 'two', 'Read offset/limit 生效');
await run(ctx, 'Edit', { file_path: 'src/c.txt', old_string: 'two', new_string: 'TWO' });
ok((await run(ctx, 'Read', { file_path: 'src/c.txt' })).file.content.includes('TWO'), 'Edit 就地替换');
await run(ctx, 'Write', { file_path: 'src/dup.txt', content: 'x\nx\n' });
ok((await failure(ctx, 'Edit', { file_path: 'src/dup.txt', old_string: 'x', new_string: 'y' })) !== null, 'Edit 多处匹配应拒绝');
ok((await run(ctx, 'Edit', { file_path: 'src/dup.txt', old_string: 'x', new_string: 'y', replace_all: true })).data === undefined, 'Edit replace_all 生效');
const glob = await run(ctx, 'Glob', { pattern: '**/*.md' });
ok(glob.numFiles >= 1 && glob.filenames.some((f) => f.endsWith('.md')), 'Glob 命中 md');
const filesOnly = await run(ctx, 'Grep', { pattern: 'beta' });
ok(filesOnly.mode === 'files_with_matches' && filesOnly.filenames.length === 1, 'Grep 默认只给文件名');
const withCtx = await run(ctx, 'Grep', { pattern: 'TWO', output_mode: 'content', '-n': true, '-C': 1 });
ok(withCtx.content.includes('TWO'), 'Grep content 模式带上下文');
const counted = await run(ctx, 'Grep', { pattern: 'one', output_mode: 'count' });
ok(counted.numLines >= 1, 'Grep count 模式');
const nbPath = join(root, 'src', 'note.ipynb');
writeFileSync(nbPath, JSON.stringify({ cells: [{ id: 'c1', cell_type: 'code', source: 'a=1' }], metadata: {}, nbformat: 4 }), 'utf8');
const nb = await run(ctx, 'NotebookEdit', { notebook_path: 'src/note.ipynb', cell_id: 'c1', new_source: 'a=2', cell_type: 'code', edit_mode: 'replace' });
ok(JSON.parse(readFileSync(nbPath, 'utf8')).cells[0].source === 'a=2' && Boolean(nb), 'NotebookEdit 替换 cell');

// ---------- 三、命令类 ----------
const bash = await run(ctx, 'Bash', { command: 'echo hi-cc', description: '打印测试串' });
ok(bash.exitCode === 0 && bash.stdout.includes('hi-cc'), 'Bash 真实执行');
ok((await failure(ctx, 'Bash', {})).code === 'invalid_input', 'Bash 缺 command 应拒绝');
const ps = await run(ctx, 'PowerShell', { command: 'Write-Output ps-ok', description: 'PowerShell 测试' });
ok(ps.stdout.includes('ps-ok') || ps.exitCode !== 0, 'PowerShell 通道可用或如实失败');
const bg = await run(ctx, 'Bash', { command: 'echo bg-line', run_in_background: true, description: '后台执行' });
ok(typeof bg.backgroundTaskId === 'string' && bg.backgroundTaskId.length > 0, 'Bash 后台返回任务 ID');
await run(ctx, 'Sleep', { seconds: 0.4 });
const bgOut = await run(ctx, 'TaskOutput', { task_id: bg.backgroundTaskId, block: true, timeout: 5000 });
ok(bgOut.retrieval_status === 'success', 'TaskOutput 读到后台结果：' + bgOut.retrieval_status);
const stopped = await run(ctx, 'TaskStop', { task_id: bg.backgroundTaskId });
ok(typeof stopped === 'object', 'TaskStop 返回结构化结果');
const slept = await run(ctx, 'Sleep', { seconds: 0.05 });
ok(slept.sleptSeconds === 0.05, 'Sleep 真实等待');
const repl = await run(ctx, 'REPL', { code: '1 + 1' });
ok(repl.result === 2, 'REPL 求值');

// ---------- 四、任务与协同 ----------
const todo = await run(ctx, 'TodoWrite', { todos: [{ content: '写协议层', status: 'in_progress', activeForm: '正在写协议层' }] });
ok(todo.newTodos.length === 1, 'TodoWrite 写入清单');
const created = await run(ctx, 'TaskCreate', { subject: '复刻任务', description: '对齐工具协议' });
const taskId = created.task.id;
ok(Boolean(taskId), 'TaskCreate 生成 ID');
ok((await run(ctx, 'TaskGet', { taskId })).task.subject === '复刻任务', 'TaskGet 读回任务');
const updated = await run(ctx, 'TaskUpdate', { taskId, status: 'completed' });
ok(updated.success && updated.statusChange.to === 'completed', 'TaskUpdate 改状态');
ok((await run(ctx, 'TaskList', {})).count >= 1, 'TaskList 列出任务');
const agent = await run(ctx, 'Agent', { description: '子任务', prompt: '查资料' });
ok(agent.status === 'completed' && String(agent.result).includes('查资料'), 'Agent 真实委派');
const skill = await run(ctx, 'Skill', { skill: 'file-search', args: '找文件' });
ok(skill.status === 'inline' || skill.name === 'file-search', 'Skill 命中已装载技能');
await run(ctx, 'TeamCreate', { team_name: 'review-team', description: '评审团队' });
const sent = await run(ctx, 'SendMessage', { to: '*', message: '同步进度' });
ok(sent.success === true, 'SendMessage 广播成功');
ok((await run(ctx, 'TeamDelete', {})).success === true, 'TeamDelete 解散团队');
const userMsg = await run(ctx, 'SendUserMessage', { message: '交付完成' });
ok(userMsg.message === '交付完成' && typeof userMsg.sentAt === 'string', 'SendUserMessage 记录时间');

// ---------- 五、交互与自省 ----------
const asked = await run(ctx, 'AskUserQuestion', { questions: [{ question: '用哪个方案？', header: '方案', options: [{ label: 'A', description: '快' }, { label: 'B', description: '稳' }] }] });
ok(asked.answers['用哪个方案？'] === 'A', 'AskUserQuestion 拿到答案');
await run(ctx, 'EnterPlanMode', {});
ok(ctx.permissionMode === 'plan', 'EnterPlanMode 切换模式');
mkdirSync(join(root, '.agent', 'plans'), { recursive: true });
writeFileSync(join(root, '.agent', 'plans', 'plan.md'), '# 计划\n1. 先看源码\n2. 再写协议层\n', 'utf8');
const plan = await run(ctx, 'ExitPlanMode', {});
ok(typeof plan.plan === 'string' && plan.plan.includes('协议层'), 'ExitPlanMode 返回计划正文');
await run(ctx, 'Config', { setting: 'theme', value: 'dark' });
ok((await run(ctx, 'Config', { setting: 'theme' })).value === 'dark', 'Config 写入后可读回');
ok(JSON.parse(await run(ctx, 'StructuredOutput', { answer: 42 })).answer === 42, 'StructuredOutput 结构化返回');
ok((await run(ctx, 'ToolSearch', { query: 'select:Read' })).matches[0] === 'Read', 'ToolSearch 精确选择');
ok((await run(ctx, 'ToolSearch', { query: 'grep' })).matches.includes('Grep'), 'ToolSearch 关键词命中');

// ---------- 六、外部与定时 ----------
const fetched = await run(ctx, 'WebFetch', { url: base + '/page', prompt: '取标题' });
ok(fetched.code === 200 && fetched.result.includes('正文内容'), 'WebFetch 抓取并清洗正文');
const searched = await run(ctx, 'WebSearch', { query: 'agent 协议' });
ok(JSON.stringify(searched.results).includes('example.com'), 'WebSearch 走注入通道');
const cron = await run(ctx, 'CronCreate', { cron: '*/5 * * * *', prompt: '巡检', recurring: true });
ok(typeof cron.nextRunAt === 'number' && cron.nextRunAt > Date.now(), 'CronCreate 计算下次触发');
ok((await run(ctx, 'CronList', {})).count >= 1, 'CronList 列出定时任务');
ok((await run(ctx, 'CronDelete', { id: cron.id })).success === true, 'CronDelete 删除定时任务');
ok((await run(ctx, 'RemoteTrigger', { action: 'run', trigger_id: 't1', body: { k: 1 } })).status === 200, 'RemoteTrigger 打到网关');

// ---------- 七、MCP 与 LSP ----------
const resources = await run(ctx, 'ListMcpResourcesTool', {});
ok(Array.isArray(resources) && resources[0].uri === 'mcp://files/a', 'ListMcpResources 返回资源');
ok((await run(ctx, 'ReadMcpResourceTool', { server: 'files', uri: 'mcp://files/a' })).contents[0].text === '资源正文', 'ReadMcpResource 读到正文');
const mcpTool = createMcpTool('files', 'Echo', { type: 'object', properties: { text: { type: 'string' } } }, 'Echo 回显');
registerProtocolTools([mcpTool, createMcpAuthTool('files')]);
ok((await run(ctx, mcpTool.name, { text: 'hi' })) === 'called:files/Echo', 'MCP 工具转发');
ok((await run(ctx, createMcpAuthTool('files').name, {})).authUrl.includes('auth.example.com'), 'McpAuth 返回授权地址');
ok((await run(ctx, 'LSP', { operation: 'goToDefinition', filePath: 'src/a.md', line: 1, character: 1 })).result.includes('definition'), 'LSP 查询');

// ---------- 八、工作树（真实 git） ----------
const repo = mkdtempSync(join(tmpdir(), 'ccproto-git-'));
spawnSync('git', ['init', '-q'], { cwd: repo, windowsHide: true });
writeFileSync(join(repo, 'README.md'), '# repo\n', 'utf8');
spawnSync('git', ['add', '.'], { cwd: repo, windowsHide: true });
spawnSync('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', 'commit', '-qm', 'init'], { cwd: repo, windowsHide: true });
const gitCtx = createProtocolContext({ workspaceRoot: repo, deps: { ...deps, now: () => Date.now() } });
const wt = await run(gitCtx, 'EnterWorktree', { name: 'feat-x' });
ok(existsSync(wt.worktreePath) && wt.worktreeBranch === 'agent/feat-x', 'EnterWorktree 创建隔离工作树');
const exit = await run(gitCtx, 'ExitWorktree', { action: 'remove', discard_changes: true });
ok(exit.action === 'remove' && !existsSync(wt.worktreePath), 'ExitWorktree 删除工作树');

// ---------- 九、与旧内核的适配 ----------
const denied = getTools({ mode: 'default', denyTools: ['Bash', 'mcp__server__*'] });
ok(!denied.some((t) => t.name === 'Bash' || t.name.startsWith('mcp__server__')), 'deny 规则过滤生效');
ok(filterToolsByDenyRules(ALL_TOOLS, { mode: 'default' }).length === 42, '无规则时不过滤');
const pooled = assembleToolPool({ mode: 'default' }, ALL_TOOLS);
ok(new Set(pooled.map((t) => t.name)).size === pooled.length, '合并同类工具去重');
const specs = protocolSpecs(deps);
ok(specs.length === 42 && specs.every((s) => s.name && s.handler && s.parameters), '42 个工具可转成内核 ToolSpec');
const readSpec = specs.find((s) => s.name === 'Read');
const kernelResult = await readSpec.handler({ file_path: 'src/a.md' }, {
  taskId: 't', workspace: { root, artifacts: root, uploads: root, tasks: root, data: root },
  sandbox: { paths: { root }, mode: 'workspace', resolveRead: (p) => join(root, p), resolveWrite: (p) => join(root, p) },
  platform: 'teacher', user: { id: 'u1', name: '测试', role: 'teacher' }, kbBaseIds: [], sessionApprovals: new Set(), revisionCounts: new Map(),
});
ok(kernelResult.ok === true && kernelResult.data.type === 'text', '内核 ToolSpec 适配器可执行');

server.close();
rmSync(root, { recursive: true, force: true });
rmSync(repo, { recursive: true, force: true });

if (fails.length) {
  console.error('✗ 失败 ' + fails.length + ' 项 / 通过 ' + pass + ' 项');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.warn('✓ 工具协议自测通过（' + pass + '/' + (pass + fails.length) + '）');