import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  // 助学 Studio 是学生端唯一的学习入口：原「提问 / 学习对话 / 可视化讲解」三页已收成一条对话流
  { path: '/', name: 'studio', component: () => import('../features/studio/StudioView.vue') },
  { path: '/classroom', name: 'classroom', component: () => import('../features/classroom/ClassroomView.vue') },
  { path: '/practice', name: 'practice', component: () => import('../features/practice/PracticeView.vue') },
  { path: '/materials', name: 'materials', component: () => import('../features/materials/MaterialsView.vue') },
  { path: '/report', name: 'report', component: () => import('../features/report/ReportView.vue') },
  { path: '/competition', name: 'competition', component: () => import('../features/competition/CompetitionView.vue') },
  { path: '/plaza', name: 'plaza', component: () => import('../features/plaza/PlazaView.vue') },
  { path: '/settings', name: 'settings', component: () => import('../features/settings/SettingsView.vue') },
  // 旧入口留跳转：书签、课堂页里的旧链接、外部分享链接不至于直接 404
  { path: '/tutor', redirect: (to) => ({ path: '/', query: to.query }) },
  { path: '/visual', redirect: (to) => ({ path: '/', query: to.query }) },
  { path: '/:pathMatch(.*)*', name: 'fallback', component: () => import('../features/studio/StudioView.vue') },
];

export const router = createRouter({ history: createWebHashHistory(), routes });
