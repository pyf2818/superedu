/** 学生端导航：三大区 + 系统。助学 Studio 是唯一学习入口，资料/练习/报告归到「资料与成长」 */
import type { NavGroupShape } from '@superedu/ui';

export const brand = { mark: '学', name: '教学工作站 · 学生端', badge: '助学' };

export const navGroups: NavGroupShape[] = [
  {
    key: 'study',
    label: 'AI 助学',
    items: [
      { key: 'studio', label: '助学 Studio', icon: 'lightbulb', to: '/', primary: true },
      { key: 'classroom', label: '我的课堂', icon: 'book', to: '/classroom' },
    ],
  },
  {
    key: 'growth',
    label: '资料与成长',
    collapsible: true,
    items: [
      { key: 'materials', label: '我的资料', icon: 'folder', to: '/materials' },
      { key: 'practice', label: '练习与错题', icon: 'clipboard', to: '/practice' },
      { key: 'report', label: '学习报告', icon: 'chart', to: '/report' },
    ],
  },
  {
    key: 'public',
    label: '赛事与广场',
    collapsible: true,
    items: [
      { key: 'competition', label: '比赛信息', icon: 'trophy', to: '/competition' },
      { key: 'plaza', label: '用户广场', icon: 'globe', to: '/plaza' },
    ],
  },
  {
    key: 'system',
    label: '系统',
    items: [{ key: 'settings', label: '设置', icon: 'settings', to: '/settings' }],
  },
];
