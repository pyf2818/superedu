/**
 * 前端缺陷回归（离线可跑，只做源码断言，不起服务）：
 * 1) 演示账号常量不再带口令：三端 auth.ts 的 DEMO_ACCOUNTS 只有 { account, label }，
 *    口令改由服务端 /auth/demo-accounts 按开关下发（auth-demo 路由默认关、口令只认部署注入的环境变量）；
 * 2) 401 只在「本来有会话」时报「会话已过期」：首屏未登录的 401 静默，不在登录页报红；
 * 3) 任务列表筛选用后端终态值 completed，不再用 done（选了永远空）；
 * 4) 事件流断线可重连：SDK 的 subscribeTaskEvents 处理 onerror，终态后关闭连接。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

let pass = 0;
let fail = 0;
function ok(name, cond, detail = '') {
  if (cond) { pass += 1; console.log('PASS ' + name); }
  else { fail += 1; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

// 1) 演示账号：前端源码里不许出现口令字段
const AUTH_FILES = [
  'apps/teacher-web/src/app/auth.ts',
  'apps/student-web/src/app/auth.ts',
  'apps/admin-web/src/app/auth.ts',
];
for (const rel of AUTH_FILES) {
  const src = read(rel);
  const block = src.slice(src.indexOf('DEMO_ACCOUNTS'), src.indexOf(']', src.indexOf('DEMO_ACCOUNTS')) + 1);
  ok(rel + ' 的 DEMO_ACCOUNTS 不含 password 字段', !block.includes('password'), block.slice(0, 80));
  ok(rel + ' 的 DEMO_ACCOUNTS 条目是 { account, label }',
    block.includes('account: string') && block.includes('label: string'));
}
// 口令只能来自部署注入的环境变量，源码里不许有明文口令常量
const authDemo = read('services/api/src/routes/auth-demo.ts');
ok('auth-demo 路由口令只认环境变量', authDemo.includes('SUPEREDU_DEMO_PASSWORD'));
ok('auth-demo 默认关（开关关时返回空清单）', /enabled:\s*demoAccountsEnabled/.test(authDemo) || authDemo.includes("enabled: false"));

// 2) 401 静默：只在本来有会话时才提示「会话已过期」
for (const rel of AUTH_FILES) {
  const src = read(rel);
  ok(rel + ' 401 提示只在已有会话时出现', src.includes('hadSession'));
}

// 3) 任务列表筛选值与后端终态对齐
const tasks = read('apps/teacher-web/src/features/tasks/TasksView.vue');
ok('任务列表筛选使用 completed（后端终态值）', tasks.includes('value="completed"'));
ok('任务列表不再有 done 筛选项', !tasks.includes('value="done"'));

// 4) 事件流断线处理：onerror 走 onError 回调，终态后关闭连接，不挂死
const api = read('packages/sdk/src/api.ts');
ok('subscribeTaskEvents 处理 onerror', /source\.onerror/.test(api));
ok('subscribeTaskEvents 终态时关闭连接', /task\.completed.*source\.close\(\)|task\.completed[\s\S]{0,200}source\.close\(\)/.test(api));

// 5) 对话记录是服务端唯一真相：界面不许自己留一份「删不掉的对话」
const TASK_FILES = [
  'apps/teacher-web/src/shared/useAgentTask.ts',
  'apps/student-web/src/app/useAgentTask.ts',
];
for (const rel of TASK_FILES) {
  const src = read(rel);
  // 快照里没有服务端对话 id → 不恢复：这种记录服务端没有，删也删不掉，不能占着对话区
  ok(rel + ' 恢复前校验服务端对话 id', /if \(!snap\.state\.conversationId\)/.test(src) && src.includes('clearSnapshot(storageKey)'));
  // 别人删掉了正打开的这段 → 对话区一起清空
  ok(rel + ' 删记录会清空当前对话区', /msg\.removed\.includes\(state\.conversationId\)/.test(src));
  // 换目录 → 正打开的那段属于旧目录，一并清掉
  ok(rel + ' 换工作空间会清空当前对话区', /msg\.workspace && state\.conversationId/.test(src));
  // 点工作伙伴 = 新建会话（按槽位点名）
  ok(rel + ' 新建会话按槽位点名处理', src.includes('newChatTarget') && src.includes('consumeNewChat'));
}
const partner = read('packages/ui/src/shell/PartnerList.vue');
ok('点工作伙伴会新建该 Agent 的会话', /requestNewChat\(path\)/.test(partner));
const history = read('packages/ui/src/agent/history.ts');
ok('对话记录只从服务端读（不再写 localStorage）', !/localStorage\.setItem\([^)]*space-history/.test(history));
ok('换工作空间会通知界面清掉旧目录的对话', history.includes('notifyWorkspaceChanged'));
const run = read('packages/ui/src/agent/conversation-run.ts');
ok('任务号失效时在同段对话里另起任务', /status === 404/.test(run) && /deps\.submit\(deps\.prompt\)/.test(run));
const convRoutes = read('services/api/src/routes/conversations.ts');
ok('删除对话会级联清任务与前文', convRoutes.includes('runtime.forget(taskId)') && convRoutes.includes('sessions.dropTasks'));
ok('对话按工作空间隔离（别的目录按不存在处理）', /record\.workspacePath !== deps\.rootFor/.test(convRoutes));
const taskRoutes = read('services/api/src/routes/tasks.ts');
ok('回放读内核状态目录（绑定目录时也能读到帧）', /runtime\.stateRoot \?\? runtime\.workspaceRoot/.test(taskRoutes));

// 6) 重开记录=接着看：回放落盘帧（计划/思考/产物），任务还在跑就续流，不假显「已完成」
const replaySrc = read('packages/ui/src/agent/conversation-replay.ts');
ok('回放把落盘帧折回状态', /createRunFolder\(state/.test(replaySrc) && replayFramesOk());
ok('终态才停，非终态标记 live 续流', /TERMINAL_STATUS\.includes/.test(replaySrc) && /live: true/.test(replaySrc));
ok('正文已由答句铺回：回放跳过 token 帧防叠写', /includeTokens = true/.test(replaySrc) && /includeTokens && frame\.event\.type === 'token'/.test(replaySrc));
ok('任务随服务重启消失：返回 live=false 不炸', /catch \{[\s\S]{0,40}return \{ seq: 0, live: false \}/.test(replaySrc));
for (const rel of TASK_FILES) {
  const src = read(rel);
  ok(rel + ' 打开记录会回放任务进度', src.includes('recoverTaskProgress') && /lastSeq = seq/.test(src) && /if \(live\) subscribe/.test(src));
}
function replayFramesOk() { try { return /folder\.apply\(frame\.event\)/.test(replaySrc); } catch { return false; } }

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
if (fail > 0) process.exitCode = 1;
