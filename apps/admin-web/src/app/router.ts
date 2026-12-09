import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  { path: '/', name: 'dashboard', component: () => import('../features/dashboard/DashboardView.vue') },
  { path: '/audit', name: 'audit', component: () => import('../features/audit/AuditView.vue') },
  { path: '/usage', name: 'usage', component: () => import('../features/usage/UsageView.vue') },
  { path: '/org', name: 'org', component: () => import('../features/org/OrgView.vue') },
  { path: '/safety', name: 'safety', component: () => import('../features/safety/SafetyView.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/' },
];

export const router = createRouter({ history: createWebHashHistory(), routes });
