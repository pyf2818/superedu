/** 路由：按 feature 懒加载，避免首屏把四大平台全部打进主包 */
import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: () => import('../features/home/HomeView.vue') },
  { path: '/teaching', name: 'teaching', component: () => import('../features/teaching/TeachingView.vue') },
  { path: '/office', name: 'office', component: () => import('../features/office/OfficeView.vue') },
  { path: '/cockpit', name: 'cockpit', component: () => import('../features/cockpit/CockpitView.vue') },
  { path: '/competition', name: 'competition', component: () => import('../features/competition/CompetitionView.vue') },
  { path: '/plaza', name: 'plaza', component: () => import('../features/plaza/PlazaView.vue') },
  { path: '/knowledge', name: 'knowledge', component: () => import('../features/knowledge/KnowledgeView.vue') },
  { path: '/materials', name: 'materials', component: () => import('../features/materials/MaterialsView.vue') },
  { path: '/practice', name: 'practice', component: () => import('../features/practice/TeacherPracticeView.vue') },
  { path: '/artifacts', name: 'artifacts', component: () => import('../features/artifacts/ArtifactsView.vue') },
  { path: '/tasks', name: 'tasks', component: () => import('../features/tasks/TasksView.vue') },
  { path: '/settings', name: 'settings', component: () => import('../features/settings/SettingsView.vue') },
  { path: '/:pathMatch(.*)*', name: 'fallback', component: () => import('../features/home/HomeView.vue') },
];

export const router = createRouter({ history: createWebHashHistory(), routes });
