/**
 * 脚手架生成器 06 · 学生端 apps/student-web + 管理端 apps/admin-web
 * 学生端与学生端共享同一套组件库与令牌，仅在「导航集合 + 数据范围」上不同（见产品方案第 6 章）。
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = process.cwd();
const files = [];
const w = (rel, content) => {
  files.push(rel);
  const p = join(ROOT, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content.replace(/\r\n/g, '\n'), 'utf8');
};

/* ────────────── 可复用片段 ────────────── */

const viteConfig = (port) => [
  "import { fileURLToPath, URL } from 'node:url';",
  "import vue from '@vitejs/plugin-vue';",
  "import { defineConfig } from 'vite';",
  '',
  'const pkg = (p: string) => fileURLToPath(new URL(p, import.meta.url));',
  '',
  'export default defineConfig({',
  "  base: './',",
  "  root: pkg('./'),",
  '  plugins: [vue()],',
  '  resolve: { alias: {',
  "    '@superedu/design-tokens/tokens.css': pkg('../../packages/design-tokens/generated/tokens.css'),",
  "    '@superedu/design-tokens': pkg('../../packages/design-tokens/src/index.ts'),",
  "    '@superedu/ui/styles/base.css': pkg('../../packages/ui/src/styles/base.css'),",
  "    '@superedu/ui': pkg('../../packages/ui/src/index.ts'),",
  "    '@superedu/sdk': pkg('../../packages/sdk/src/index.ts'),",
  "    '@': pkg('./src'),",
  '  } },',
  '  server: { port: ' + port + ', open: false,',
  "    // 开发期把 /api 透传给本地服务，前端与后端同源，避免 CORS 与 cookie 问题",
  "    proxy: { '/api': { target: 'http://localhost:8787', changeOrigin: true } } },",
  "  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false },",
  '});',
  '',
].join('\n');

const indexHtml = (title) => [
  '<!DOCTYPE html>',
  '<html lang="zh-CN" data-theme="light">',
  '<head>',
  '  <meta charset="UTF-8" />',
  '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
  '  <title>' + title + '</title>',
  '  <script>',
  '    /* 首帧防闪：必须在样式表之前同步写入主题 */',
  '    (function () {',
  '      try {',
  "        var m = localStorage.getItem('superedu-theme') || 'system';",
  "        var dark = m === 'dark' || (m === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);",
  "        document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');",
  '      } catch (e) { /* 忽略 */ }',
  '    })();',
  '  </script>',
  '</head>',
  '<body>',
  '  <div id="app"></div>',
  '  <script type="module" src="/src/main.ts"></script>',
  '</body>',
  '</html>',
  '',
].join('\n');

const envDts = [
  '/// <reference types="vite/client" />',
  '',
  "declare module '*.vue' {",
  "  import type { DefineComponent } from 'vue';",
  '  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>;',
  '  export default component;',
  '}',
  '',
].join('\n');

const tsconfig = JSON.stringify({
  extends: '../../tsconfig.base.json',
  compilerOptions: { types: ['vite/client'] },
  include: ['src/**/*.ts', 'src/**/*.vue', 'vite.config.ts'],
}, null, 2) + '\n';

const mainTs = [
  "import { createApp } from 'vue';",
  "import { initTheme } from '@superedu/ui';",
  "import '@superedu/design-tokens/tokens.css';",
  "import '@superedu/ui/styles/base.css';",
  "import App from './App.vue';",
  "import { router } from './app/router.ts';",
  '',
  'initTheme();',
  "createApp(App).use(router).mount('#app');",
  '',
].join('\n');

function stubView(title, desc, milestone, modules) {
  const mods = modules.map((m) => "  { name: '" + m[0] + "', plan: '" + m[1] + "', milestone: '" + m[2] + "' },").join('\n');
  return [
    '<template>',
    '  <AppPage :title="PAGE_TITLE" :description="PAGE_DESC">',
    '    <template #actions><AppTag tone="warning">{{ MILESTONE }} 起建设</AppTag></template>',
    '    <div class="grid">',
    '      <AppCard v-for="m in modules" :key="m.name" :title="m.name" :description="m.plan">',
    '        <AppTag tone="neutral">交付里程碑 {{ m.milestone }}</AppTag>',
    '      </AppCard>',
    '    </div>',
    '  </AppPage>',
    '</template>',
    '',
    '<script setup lang="ts">',
    "import { AppCard, AppPage, AppTag } from '@superedu/ui';",
    '',
    "const PAGE_TITLE = '" + title + "';",
    "const PAGE_DESC = '" + desc + "';",
    "const MILESTONE = '" + milestone + "';",
    '',
    'const modules = [',
    mods,
    '];',
    '</script>',
    '',
    '<style scoped>',
    '.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: var(--space-4); }',
    '</style>',
    '',
  ].join('\n');
}

/* ────────────── 学生端 ────────────── */

const S = 'apps/student-web/';

w(S + 'package.json', JSON.stringify({
  name: '@superedu/student-web',
  version: '0.1.0',
  private: true,
  type: 'module',
  scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview', typecheck: 'vue-tsc --noEmit' },
  dependencies: { vue: '^3.5.13', 'vue-router': '^4.5.0' },
  devDependencies: { '@vitejs/plugin-vue': '^5.2.1', typescript: '~5.7.2', vite: '^6.0.7', 'vue-tsc': '^2.2.0' },
}, null, 2) + '\n');
w(S + 'vite.config.ts', viteConfig(5174));
w(S + 'tsconfig.json', tsconfig);
w(S + 'index.html', indexHtml('教学工作站 · 学生端'));
w(S + 'src/env.d.ts', envDts);
w(S + 'src/main.ts', mainTs);

w(S + 'src/app/navigation.ts', [
  '/** 学生端导航：仅有助学与公开信息能力（不含备课、办公、电脑控制） */',
  "import type { NavGroupShape } from '@superedu/ui';",
  '',
  "export const brand = { mark: '学', name: '教学工作站 · 学生端' };",
  '',
  'export const navGroups: NavGroupShape[] = [',
  '  {',
  "    key: 'study',",
  "    label: '学习',",
  '    items: [',
  "      { key: 'home', label: '提问', icon: 'sparkles', to: '/' },",
  "      { key: 'classroom', label: '我的课堂', icon: 'book', to: '/classroom' },",
  "      { key: 'tutor', label: '学习对话', icon: 'lightbulb', to: '/tutor' },",
  "      { key: 'visual', label: '可视化讲解', icon: 'play', to: '/visual' },",
  "      { key: 'practice', label: '练习与错题', icon: 'clipboard', to: '/practice', badge: '5' },",
  '    ],',
  '  },',
  '  {',
  "    key: 'resources',",
  "    label: '我的资源',",
  '    collapsible: true,',
  '    items: [',
  "      { key: 'materials', label: '我的资料', icon: 'folder', to: '/materials' },",
  "      { key: 'report', label: '学习报告', icon: 'chart', to: '/report' },",
  '    ],',
  '  },',
  '  {',
  "    key: 'public',",
  "    label: '公开信息',",
  '    collapsible: true,',
  '    items: [',
  "      { key: 'competition', label: '比赛信息', icon: 'trophy', to: '/competition' },",
  "      { key: 'plaza', label: '用户广场', icon: 'globe', to: '/plaza' },",
  '    ],',
  '  },',
  '  {',
  "    key: 'system',",
  "    label: '系统',",
  "    items: [{ key: 'settings', label: '设置', icon: 'settings', to: '/settings' }],",
  '  },',
  '];',
  '',
].join('\n'));

w(S + 'src/app/session.ts', [
  '/** 学生会话上下文（M1 接入后端后改为按登录态拉取） */',
  "import type { SidebarUserShape } from '@superedu/ui';",
  '',
  "export const currentUser: SidebarUserShape = { name: '小林', subLabel: '学生 · 计算机应用技术 2301', unread: 1 };",
  '',
  'export interface CourseCard { id: string; name: string; teacher: string; updated: string }',
  '',
  'export const myCourses: CourseCard[] = [',
  "  { id: 'c1', name: '数据结构与算法', teacher: '陈老师', updated: '3 个资料已更新' },",
  "  { id: 'c2', name: '计算机网络技术', teacher: '王老师', updated: '昨天更新课件' },",
  "  { id: 'c3', name: 'Python 程序设计', teacher: '李老师', updated: '2 天前更新' },",
  '];',
  '',
].join('\n'));

w(S + 'src/app/router.ts', [
  "import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router';",
  '',
  'const routes: RouteRecordRaw[] = [',
  "  { path: '/', name: 'home', component: () => import('../features/home/HomeView.vue') },",
  "  { path: '/classroom', name: 'classroom', component: () => import('../features/classroom/ClassroomView.vue') },",
  "  { path: '/tutor', name: 'tutor', component: () => import('../features/tutor/TutorView.vue') },",
  "  { path: '/visual', name: 'visual', component: () => import('../features/visual/VisualView.vue') },",
  "  { path: '/practice', name: 'practice', component: () => import('../features/practice/PracticeView.vue') },",
  "  { path: '/materials', name: 'materials', component: () => import('../features/materials/MaterialsView.vue') },",
  "  { path: '/report', name: 'report', component: () => import('../features/report/ReportView.vue') },",
  "  { path: '/competition', name: 'competition', component: () => import('../features/competition/CompetitionView.vue') },",
  "  { path: '/plaza', name: 'plaza', component: () => import('../features/plaza/PlazaView.vue') },",
  "  { path: '/settings', name: 'settings', component: () => import('../features/settings/SettingsView.vue') },",
  "  { path: '/:pathMatch(.*)*', name: 'fallback', component: () => import('../features/home/HomeView.vue') },",
  '];',
  '',
  'export const router = createRouter({ history: createWebHashHistory(), routes });',
  '',
].join('\n'));

w(S + 'src/App.vue', [
  '<template>',
  '  <AppShell :brand="brand" :nav-groups="navGroups" :user="currentUser">',
  '    <template #topbar-actions>',
  '      <AppIconButton name="search" label="搜索" />',
  '      <AppIconButton name="bell" label="通知" />',
  '    </template>',
  '    <RouterView />',
  '  </AppShell>',
  '</template>',
  '',
  '<script setup lang="ts">',
  "import { RouterView } from 'vue-router';",
  "import { AppIconButton, AppShell } from '@superedu/ui';",
  "import { brand, navGroups } from './app/navigation.ts';",
  "import { currentUser } from './app/session.ts';",
  '</script>',
  '',
].join('\n'));

w(S + 'src/features/home/HomeView.vue', [
  '<template>',
  '  <div class="home">',
  '    <h1 class="home__title">今天想学什么？</h1>',
  '    <p class="home__sub">可以问课程里的知识、上传资料让我讲解，也可以让我做成动画演示。</p>',
  '    <ComposerBox v-model="draft" class="home__composer" placeholder="例如：老师讲的二叉树遍历我没懂，帮我用动画讲一遍" @submit="onSubmit">',
  '      <template #left>',
  '        <AppIconButton name="plus" label="上传资料" />',
  '        <AppButton size="sm" icon="book">我的课程</AppButton>',
  '        <AppButton size="sm" icon="lightbulb">引导我学</AppButton>',
  '      </template>',
  '      <template #footer>',
  '        <span>仅检索你已选课程的公开资料</span>',
  '        <span>AI 会引导你思考，不代写作业</span>',
  '      </template>',
  '    </ComposerBox>',
  '    <h2 class="home__h2">我的课程</h2>',
  '    <div class="home__grid">',
  '      <AppCard v-for="c in myCourses" :key="c.id" :title="c.name" :description="c.teacher">',
  '        <AppTag tone="primary">{{ c.updated }}</AppTag>',
  '      </AppCard>',
  '    </div>',
  '  </div>',
  '</template>',
  '',
  '<script setup lang="ts">',
  "import { ref } from 'vue';",
  "import { AppButton, AppCard, AppIconButton, AppTag, ComposerBox } from '@superedu/ui';",
  "import { myCourses } from '../../app/session.ts';",
  '',
  'const draft = ref(\'\');',
  '',
  'function onSubmit(value: string): void {',
  '  console.warn(\'[M0] 助学对话待接入 Agent 运行时：\', value);',
  '}',
  '</script>',
  '',
  '<style scoped>',
  '.home { max-width: var(--layout-content-max); margin: 0 auto; padding: var(--space-12) var(--space-6) var(--space-10); }',
  '.home__title { font-size: var(--font-size-3xl); font-weight: var(--font-weight-bold); }',
  '.home__sub { margin-top: var(--space-3); color: var(--color-text-secondary); font-size: var(--font-size-lg); }',
  '.home__composer { margin: var(--space-6) 0 var(--space-8); }',
  '.home__h2 { font-size: var(--font-size-lg); font-weight: var(--font-weight-semibold); margin-bottom: var(--space-3); }',
  '.home__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: var(--space-4); }',
  '</style>',
  '',
].join('\n'));

const studentStubs = [
  ['classroom/ClassroomView.vue', '我的课堂', '只展示教师已设为「公开」的课程知识库，非公开内容任何检索都无法触达。', 'M6', [
    ['课程与资料', '已选课程列表、教师公开课件与学习资料包', 'M6'],
    ['章节导航', '按章节/知识点组织，支持按课时定位内容', 'M6'],
    ['课堂回看', '课件翻阅、重点标注、与课堂内容联动的测验', 'M6'],
  ]],
  ['tutor/TutorView.vue', '学习对话', '基于课程资料的引用式对话：先定位卡点，再分步引导，引用可点回原文核对。', 'M6', [
    ['引用式问答', '每条结论带章节页码引用，可点开原文', 'M6'],
    ['引导式讲解', '苏格拉底式追问与分步提示，学生先想再做', 'M6'],
    ['学术诚信护栏', '不代写作业与论文，改为提纲与自查清单', 'M6'],
  ]],
  ['visual/VisualView.vue', '可视化讲解', '把抽象知识点转成可交互动画与思维导图，支持保存与分享到广场。', 'M6', [
    ['分步动画', '原理动画、过程演示、可暂停与参数可调', 'M6'],
    ['思维导图与图表', '结构梳理、公式推导、数据关系可视化', 'M6'],
    ['保存与分享', '产物可保存到我的资料，或发布到广场作品', 'M6'],
  ]],
  ['practice/PracticeView.vue', '练习与错题', '基于课程内容生成练习，错题自动归因并给出变式训练。', 'M6', [
    ['随堂与课后练习', '按知识点生成，难度分层', 'M6'],
    ['错题本与归因', '记录错因类型，定位薄弱知识点', 'M6'],
    ['变式训练', '同类变式题推荐，直到掌握', 'M7'],
  ]],
  ['materials/MaterialsView.vue', '我的资料', '上传课件、笔记、试卷与录音，自动解析入个人知识库；仅本人可见。', 'M6', [
    ['上传与解析', 'PDF/Word/PPT/图片 OCR/录音转写', 'M6'],
    ['个人知识库', '按课程或主题分库，仅本人可见', 'M6'],
    ['资料内问答', '针对上传资料提问，答案带页码引用', 'M6'],
  ]],
  ['report/ReportView.vue', '学习报告', '周报与章节掌握度、学习时长与薄弱点；数据仅本人与授权教师可见。', 'M7', [
    ['学习周报', '学习时长、完成任务、知识点覆盖', 'M7'],
    ['掌握度画像', '按章节的能力达成度与趋势', 'M7'],
    ['提升建议', '基于薄弱点推荐学习路径', 'M7'],
  ]],
  ['competition/CompetitionView.vue', '比赛信息', '浏览公开的赛事时间线、赛程与规程文件，关注后可收到关键节点提醒。', 'M5', [
    ['时间线与赛程', '赛事层级、报名与比赛节点一目了然', 'M5'],
    ['文件预览下载', '规程与方案在线预览、按需下载', 'M5'],
    ['关注与提醒', '关注赛道与赛项，节点变更及时通知', 'M5'],
  ]],
  ['plaza/PlazaView.vue', '用户广场', '浏览与发布：咨询求教、学习心得、把生成的动画网页分享给同学。', 'M6', [
    ['内容浏览', '推荐、关注流、话题与热榜', 'M6'],
    ['互动', '点赞、评论、收藏、关注作者', 'M6'],
    ['作品分享', '把自己的可视化作品发布（沙箱预览）', 'M6'],
  ]],
  ['settings/SettingsView.vue', '设置', '个人设置：主题外观、通知偏好、隐私与数据管理。', 'M0/M7', [
    ['外观与主题', '主题三态、字号、密度、动效开关', 'M0'],
    ['通知偏好', '任务完成、提醒、广场互动通知', 'M6'],
    ['隐私与数据', '资料与对话导出、清除、授权管理', 'M7'],
  ]],
];
for (const [path, title, desc, ms, mods] of studentStubs) w(S + 'src/features/' + path, stubView(title, desc, ms, mods));

/* ────────────── 管理端（占位，结构与入口先定下来） ────────────── */

const A = 'apps/admin-web/';

w(A + 'package.json', JSON.stringify({
  name: '@superedu/admin-web',
  version: '0.1.0',
  private: true,
  type: 'module',
  scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview', typecheck: 'vue-tsc --noEmit' },
  dependencies: { vue: '^3.5.13', 'vue-router': '^4.5.0' },
  devDependencies: { '@vitejs/plugin-vue': '^5.2.1', typescript: '~5.7.2', vite: '^6.0.7', 'vue-tsc': '^2.2.0' },
}, null, 2) + '\n');
w(A + 'vite.config.ts', viteConfig(5172));
w(A + 'tsconfig.json', tsconfig);
w(A + 'index.html', indexHtml('教学工作站 · 管理端'));
w(A + 'src/env.d.ts', envDts);
w(A + 'src/main.ts', mainTs);

w(A + 'src/app/router.ts', [
  "import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router';",
  '',
  'const routes: RouteRecordRaw[] = [',
  "  { path: '/', name: 'dashboard', component: () => import('../features/dashboard/DashboardView.vue') },",
  "  { path: '/:pathMatch(.*)*', redirect: '/' },",
  '];',
  '',
  'export const router = createRouter({ history: createWebHashHistory(), routes });',
  '',
].join('\n'));

w(A + 'src/App.vue', [
  '<template>',
  '  <AppShell :brand="brand" :nav-groups="navGroups" :user="currentUser">',
  '    <RouterView />',
  '  </AppShell>',
  '</template>',
  '',
  '<script setup lang="ts">',
  "import { RouterView } from 'vue-router';",
  "import { AppShell, type NavGroupShape, type SidebarUserShape } from '@superedu/ui';",
  '',
  "const brand = { mark: '管', name: '教学工作站 · 管理端' };",
  "const currentUser: SidebarUserShape = { name: '管理员', subLabel: '信息中心' };",
  'const navGroups: NavGroupShape[] = [',
  "  { key: 'system', label: '系统', items: [{ key: 'dashboard', label: '治理看板', icon: 'chart', to: '/' }] },",
  '];',
  '</script>',
  '',
].join('\n'));

w(A + 'src/features/dashboard/DashboardView.vue',
  stubView('管理端治理看板', '设置中心、审计合规与成本配额的管理侧入口（产品方案第 9 章），先定结构后补能力。', 'M7', [
    ['组织与成员', '院系/专业/班级维护、成员导入与角色分配', 'M7'],
    ['Agent 策略中心', '沙箱模式、审批策略、站点白名单、危险命令规则', 'M1'],
    ['模型与算力', '能力位映射、本地模型接入、配额与降级策略', 'M1'],
    ['审计与合规', '审计查询导出、敏感操作告警、日志保留期', 'M7'],
    ['内容安全', '敏感词库、AI 预审阈值、人工复核队列', 'M6'],
    ['成本看板', '按机构/平台/用户分摊与账单导出', 'M7'],
  ]));

console.log('generator 06 (student + admin) done, files:', files.length);