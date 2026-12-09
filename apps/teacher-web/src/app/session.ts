/** 会话上下文（M1 接入后端后改为按登录态拉取；当前为脚手架演示数据） */
import type { SidebarUserShape } from '@superedu/ui';

export const currentUser: SidebarUserShape = {
  name: '陈老师',
  subLabel: '教师 · 信息工程学院',
  unread: 2,
};

export interface RecentSession { id: string; title: string; time: string; to: string }

export const recentSessions: RecentSession[] = [
  { id: 's1', title: '《数据结构》第 6 章备课', time: '17 分钟前', to: '/' },
  { id: 's2', title: '教务系统材料填报', time: '1 小时前', to: '/office' },
  { id: 's3', title: '2026 省赛赛道信息整理', time: '昨天', to: '/competition' },
  { id: 's4', title: '期末试卷组卷', time: '2 天前', to: '/artifacts' },
];
