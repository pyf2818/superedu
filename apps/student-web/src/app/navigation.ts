/**
 * 学生端导航：助学 Studio 与赛事入口由左侧「工作伙伴」承担（折叠时只显示伙伴头像），
 * 设置收在侧栏底部用户卡右侧；侧栏只列伙伴替代不了的功能页，不做折叠收纳。
 */
import type { NavGroupShape } from '@superedu/ui';

export const brand = { mark: '学', name: '教学工作站 · 学生端', badge: '助学' };

export const navGroups: NavGroupShape[] = [
  {
    key: 'study',
    label: '课堂',
    items: [
      { key: 'classroom', label: '我的课堂', icon: 'book', to: '/classroom' },
      { key: 'materials', label: '我的资料', icon: 'folder', to: '/materials' },
      { key: 'practice', label: '练习与错题', icon: 'clipboard', to: '/practice' },
      { key: 'report', label: '学习报告', icon: 'chart', to: '/report' },
      { key: 'plaza', label: '用户广场', icon: 'globe', to: '/plaza' },
    ],
  },
];
