/** 学生会话上下文（M1 接入后端后改为按登录态拉取） */
import type { SidebarUserShape } from '@superedu/ui';

export const currentUser: SidebarUserShape = { name: '小林', subLabel: '学生 · 计算机应用技术 2301', unread: 1 };

export interface CourseCard { id: string; name: string; teacher: string; updated: string }

export const myCourses: CourseCard[] = [
  { id: 'c1', name: '数据结构与算法', teacher: '陈老师', updated: '3 个资料已更新' },
  { id: 'c2', name: '计算机网络技术', teacher: '王老师', updated: '昨天更新课件' },
  { id: 'c3', name: 'Python 程序设计', teacher: '李老师', updated: '2 天前更新' },
];
