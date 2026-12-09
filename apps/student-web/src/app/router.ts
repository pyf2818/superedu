import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: () => import('../features/home/HomeView.vue') },
  { path: '/classroom', name: 'classroom', component: () => import('../features/classroom/ClassroomView.vue') },
  { path: '/tutor', name: 'tutor', component: () => import('../features/tutor/TutorView.vue') },
  { path: '/visual', name: 'visual', component: () => import('../features/visual/VisualView.vue') },
  { path: '/practice', name: 'practice', component: () => import('../features/practice/PracticeView.vue') },
  { path: '/materials', name: 'materials', component: () => import('../features/materials/MaterialsView.vue') },
  { path: '/report', name: 'report', component: () => import('../features/report/ReportView.vue') },
  { path: '/competition', name: 'competition', component: () => import('../features/competition/CompetitionView.vue') },
  { path: '/plaza', name: 'plaza', component: () => import('../features/plaza/PlazaView.vue') },
  { path: '/settings', name: 'settings', component: () => import('../features/settings/SettingsView.vue') },
  { path: '/:pathMatch(.*)*', name: 'fallback', component: () => import('../features/home/HomeView.vue') },
];

export const router = createRouter({ history: createWebHashHistory(), routes });
