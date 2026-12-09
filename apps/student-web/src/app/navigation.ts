/** 学生端导航：仅有助学与公开信息能力（不含备课、办公、电脑控制） */
import type { NavGroupShape } from '@superedu/ui';

export const brand = { mark: '学', name: '教学工作站 · 学生端' };

export const navGroups: NavGroupShape[] = [
  {
    key: 'study',
    label: '学习',
    items: [
      { key: 'home', label: '提问', icon: 'nib', to: '/' },
      { key: 'classroom', label: '我的课堂', icon: 'book', to: '/classroom' },
      { key: 'tutor', label: '学习对话', icon: 'lightbulb', to: '/tutor' },
      { key: 'visual', label: '可视化讲解', icon: 'play', to: '/visual' },
      { key: 'practice', label: '练习与错题', icon: 'clipboard', to: '/practice' },
    ],
  },
  {
    key: 'resources',
    label: '我的资源',
    collapsible: true,
    items: [
      { key: 'materials', label: '我的资料', icon: 'folder', to: '/materials' },
      { key: 'report', label: '学习报告', icon: 'chart', to: '/report' },
    ],
  },
  {
    key: 'public',
    label: '公开信息',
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
