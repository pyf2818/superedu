/**
 * 教师端一级导航：三个 Agent 由左下「工作伙伴」承担，设置收在侧栏底部用户卡右侧，
 * 这里只列伙伴替代不了的功能页，平铺展示，不再做折叠收纳。
 */
import type { NavGroupShape } from '@superedu/ui';

export const brand = { mark: '教', name: '教学工作站 · 教师端', badge: 'AI' };

export const navGroups: NavGroupShape[] = [
  {
    key: 'resources',
    label: '教学与协同',
    items: [
      { key: 'space', label: '知识库', icon: 'folder', to: '/space/kb' },
      { key: 'tasks', label: '任务与空间', icon: 'tasks', to: '/tasks' },
      { key: 'plaza', label: '用户广场', icon: 'globe', to: '/plaza' },
      { key: 'schedule', label: '定时任务', icon: 'clock', to: '/schedule' },
    ],
  },
];