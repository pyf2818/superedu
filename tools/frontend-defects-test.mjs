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

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
if (fail > 0) process.exitCode = 1;
