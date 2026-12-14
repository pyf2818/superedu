/**
 * 内核统一性自检（无服务即可跑）：确认「执行控制 / 审计」不再是一个独立模块，
 * 而是每个 Agent 共用的内核能力——同一份工具目录、同一套流式事件、同样的电脑控制与浏览器通道。
 * 检查的是真实文件与真实工具注册表，不看文档怎么写。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createToolRegistry } from '../agent-runtime/src/tools/registry.ts';
import { buildCatalog, groupCatalog } from '../agent-runtime/src/tools/catalog.ts';

const ROOT = process.cwd();
let failed = 0;
let passed = 0;

function ok(name, cond, detail = '') {
  if (cond) { passed += 1; console.log('✔ ' + name + (detail ? '  ' + detail : '')); }
  else { failed += 1; console.log('✘ ' + name + (detail ? '  ' + detail : '')); }
}

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

/* 1. 独立模块必须真的没了：导航、路由、页面文件 */
const nav = read('apps/teacher-web/src/app/navigation.ts');
ok('教师端导航不再有「执行与审计」入口', !nav.includes('cockpit') && !nav.includes('执行与审计'));

const router = read('apps/teacher-web/src/app/router.ts');
ok('路由不再挂 CockpitView（旧地址重定向到教学对话）', !router.includes('CockpitView') && router.includes("'/cockpit'"));
ok('/cockpit 旧地址仍可用（重定向，不是 404）', /path: '\/cockpit', redirect: '\/teaching'/.test(router));

const cockpitDir = join(ROOT, 'apps/teacher-web/src/features/cockpit');
const cockpitFiles = existsSync(cockpitDir) ? readdirSync(cockpitDir).filter((f) => f.endsWith('.vue')) : [];
ok('驾驶舱页面文件已移除（不靠隐藏导航留死代码）', cockpitFiles.length === 0, cockpitFiles.join(','));

/* 2. 每个 Agent 都拿同一份能力目录：每个入口一个都不能少 */
const AGENT_VIEWS = [
  'apps/teacher-web/src/features/home/HomeView.vue',
  'apps/teacher-web/src/features/teaching/TeachingView.vue',
  'apps/teacher-web/src/features/office/OfficeView.vue',
  'apps/teacher-web/src/features/competition/CompetitionView.vue',
  // 学生端已收成唯一的「助学 Studio」（原 tutor/visual 两页已合并，见 M29 与 V2 方案 5.4）
  'apps/student-web/src/features/studio/StudioView.vue',
];
for (const view of AGENT_VIEWS) {
  const text = read(view);
  const scoped = /fetchCapabilities\('(teaching|office|competition|study)'\)|fetchCapabilities\(key\.value/.test(text);
  ok(view.replace(/^apps\//, '') + ' 接入本 Agent 的能力目录',
    text.includes('useCapabilityCatalog(') && text.includes(':catalog="capabilities"') && scoped);
}

/* 3. 工具目录：不传平台是全集（历史兼容），传平台给该 Agent 的子集；能力分工见 profiles.ts */
const specs = createToolRegistry().specs();
const names = specs.map((s) => s.name);
ok('工具注册表包含电脑控制动作', names.some((n) => n.startsWith('computer.')), names.filter((n) => n.startsWith('computer.')).join(','));
ok('工具注册表包含浏览器自动化动作', names.some((n) => n.startsWith('browser.')), names.filter((n) => n.startsWith('browser.')).join(','));
ok('工具注册表包含工作区文件动作', names.some((n) => n.startsWith('fs.')));

const registry = read('agent-runtime/src/tools/registry.ts');
ok('注册表支持按平台给子集（specs(platform)），且不再用环境变量开关',
  registry.includes('specs(platform?: string)') && !registry.includes('SUPEREDU_CC_TOOLS'));

const registryImpl = createToolRegistry();
const officeNames = registryImpl.specs('office').map((s) => s.name);
ok('每个 Agent 都拿到全部工具（后台能力必备，不按 Agent 砍能力）',
  officeNames.length === names.length && officeNames.every((n) => names.includes(n)),
  '办公=' + officeNames.length + ' 全集=' + names.length);
ok('Agent 之间的差别体现在默认推荐顺序',
  officeNames.slice(0, 5).join(',') !== names.slice(0, 5).join(','),
  officeNames.slice(0, 5).join(','));

const groups = groupCatalog(buildCatalog(specs));
const groupKeys = groups.map((g) => g.group);
ok('能力目录覆盖文件/产物/电脑/浏览器等分组', ['fs', 'doc', 'page', 'computer', 'browser'].every((g) => groupKeys.includes(g)),
  groupKeys.join(','));

/* 4. 服务端的说法：能力目录接口存在，且不再按角色拒绝电脑控制 */
const meta = read('services/api/src/routes/meta.ts');
ok('服务端提供 /meta/capabilities（前端不自己编一份能力清单）',
  meta.includes("'/api/v1/meta/capabilities'") && meta.includes('catalogGroups(profile.key)') && meta.includes('channel'));
ok('能力目录按 platform 参数区分 Agent，非法平台直接拒',
  meta.includes("query.get('platform')") && meta.includes("error: 'bad_platform'"));
const cockpitRoute = read('services/api/src/routes/cockpit.ts');
ok('电脑控制不再按学生角色一刀切 403（安全靠风险级与人工确认）', !cockpitRoute.includes('denyIfStudent'));
ok('驾驶舱读取接口对所有登录角色开放', cockpitRoute.includes("roles: ['teacher', 'student', 'org_admin', 'auditor']"));

/** 浏览器自动化同样是内核能力：通道与运行记录都不按角色切，白名单维护才留给管理角色 */
const channelRoute = read('services/api/src/routes/channel.ts');
ok('浏览器通道对所有登录角色开放', channelRoute.includes("const TEACHING_ROLES = ['teacher', 'student', 'org_admin', 'auditor']"));
const channelRuns = read('services/api/src/routes/channel-runs.ts');
ok('浏览器运行与审批记录对所有登录角色开放', channelRuns.includes("const ROLES = ['teacher', 'student', 'org_admin', 'auditor']"));

/* 5. 流式输出是内核事件，不是某个页面的专属能力：任务事件流接口仍在 */
const tasksRoute = read('services/api/src/routes/tasks.ts');
ok('任务事件流接口保留（流式输出走同一条通道）', tasksRoute.includes('/api/v1/tasks/:id/stream'));

/* 6. 只有一条执行路径：内核不再有「计划驱动 / 逐步决策」双轨开关 */
const runtimeIndex = read('agent-runtime/src/index.ts');
ok('运行时只有一条提交路径（无双内核开关）', !runtimeIndex.includes('SUPEREDU_KERNEL'));
const runtimeApi = read('agent-runtime/src/runtime-api.ts');
ok('Runtime 契约里没有第二个内核入口', !runtimeApi.includes('runPi') && !runtimeApi.includes('kernel'));
const taskRunner = read('agent-runtime/src/task-runner.ts');
ok('产品路径只调用计划驱动内核', (taskRunner.match(/runTask\(/g) ?? []).length === 1 && !runtimeIndex.includes('runTask('));
const piKernel = read('agent-runtime/src/core/kernel-pi.ts');
ok('pi 内核已明确标注为参考实现（不接主链路）', piKernel.includes('参考实现') || piKernel.includes('不接主链路'));

/* 7. 任务归属：别人的任务读不到、取消不了、更不能追加消息 */
ok('任务快照带归属字段', runtimeApi.includes('ownerId: string'));
ok('任务路由按归属收口', tasksRoute.includes('ownTask('));
const taskActions = read('services/api/src/routes/task-actions.ts');
ok('续跑接口校验归属后再放行', taskActions.includes("'/api/v1/tasks/:id/messages'") && taskActions.includes('ownTask('));

console.log('\n内核统一性自检：通过 ' + passed + ' / ' + (passed + failed));
if (failed > 0) process.exitCode = 1;