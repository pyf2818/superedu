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
    redirect: '/space/curriculum',
    children: [
      { path: 'curriculum', name: 'curriculum', component: () => import('../features/curriculum/CurriculumView.vue') },
      { path: 'knowledge', name: 'knowledge', component: () => import('../features/knowledge/KnowledgeView.vue') },
      { path: 'materials', name: 'materials', component: () => import('../features/materials/MaterialsView.vue') },
      { path: 'artifacts', name: 'artifacts', component: () => import('../features/artifacts/ArtifactsView.vue') },
      { path: 'practice', name: 'practice', component: () => import('../features/practice/TeacherPracticeView.vue') },
    ],
  },
  { path: '/knowledge', redirect: '/space/knowledge' },
  { path: '/materials', redirect: '/space/materials' },
  { path: '/artifacts', redirect: '/space/artifacts' },
  { path: '/practice', redirect: '/space/practice' },
  { path: '/tasks', name: 'tasks', component: () => import('../features/tasks/TasksView.vue') },
  { path: '/settings', name: 'settings', component: () => import('../features/settings/SettingsView.vue') },
  { path: '/:pathMatch(.*)*', name: 'fallback', component: () => import('../features/home/HomeView.vue') },
];

export const router = createRouter({ history: createWebHashHistory(), routes });
