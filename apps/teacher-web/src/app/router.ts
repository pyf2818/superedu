/** 路由：按 feature 懒加载；资源管理收归统一 /space 标签页，旧路径保持平滑跳转 */
import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router';
import SpaceLayout from './SpaceLayout.vue';

const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: () => import('../features/home/HomeView.vue') },
  { path: '/teaching', name: 'teaching', component: () => import('../features/teaching/TeachingView.vue') },
  { path: '/office', name: 'office', component: () => import('../features/office/OfficeView.vue') },
  { path: '/cockpit', redirect: '/teaching' },
  { path: '/competition', name: 'competition', component: () => import('../features/competition/CompetitionView.vue') },
  { path: '/plaza', name: 'plaza', component: () => import('../features/plaza/PlazaView.vue') },
  {
    path: '/space',
    component: SpaceLayout,
    redirect: '/space/kb',
    children: [
      { path: 'kb', name: 'kb', component: () => import('../features/kb/KnowledgeHubView.vue') },
      // 旧分区各自独立存在过，现在全部收敛到知识库；保留子路径做重定向，深链不会 404
      { path: 'materials', redirect: '/space/kb' },
      { path: 'knowledge', redirect: '/space/kb' },
      { path: 'curriculum', redirect: '/space/kb' },
      { path: 'artifacts', redirect: '/space/kb' },
      { path: 'practice', name: 'practice', component: () => import('../features/practice/TeacherPracticeView.vue') },
    ],
  },
  { path: '/knowledge', redirect: '/space/kb' },
  { path: '/materials', redirect: '/space/kb' },
  { path: '/artifacts', redirect: '/space/kb' },
  { path: '/practice', redirect: '/space/practice' },
  { path: '/tasks', name: 'tasks', component: () => import('../features/tasks/TasksView.vue') },
  { path: '/schedule', name: 'schedule', component: () => import('../features/schedule/ScheduleView.vue') },
  { path: '/settings', name: 'settings', component: () => import('../features/settings/SettingsView.vue') },
  { path: '/:pathMatch(.*)*', name: 'fallback', component: () => import('../features/home/HomeView.vue') },
];

export const router = createRouter({ history: createWebHashHistory(), routes });
