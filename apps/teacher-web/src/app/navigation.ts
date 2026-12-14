/** 教师端一级导航：工作区（3个Agent对话）+ 教学空间（课程/知识库/资料/产物/题库合一）+ 广场 + 设置 */
import type { NavGroupShape } from '@superedu/ui';

export const brand = { mark: '教', name: '教学工作站 · 教师端', badge: 'AI' };

export const navGroups: NavGroupShape[] = [
  {
    key: 'main',
    label: '工作区',
    items: [
      { key: 'home', label: '新建任务', icon: 'nib', to: '/', primary: true },
      { key: 'teaching', label: '教学对话', icon: 'book', to: '/teaching' },
      { key: 'office', label: '办公对话', icon: 'clipboard', to: '/office' },
      { key: 'competition', label: '竞赛对话', icon: 'trophy', to: '/competition' },
    ],
  },
  {
    key: 'resources',
    label: '教学与协同',
    collapsible: true,
    items: [
      { key: 'space', label: '教学空间', icon: 'folder', to: '/space' },
      { key: 'tasks', label: '任务与空间', icon: 'tasks', to: '/tasks' },
      { key: 'plaza', label: '用户广场', icon: 'globe', to: '/plaza' },
    ],
  },
  {
    key: 'system',
    label: '系统',
    items: [{ key: 'settings', label: '设置', icon: 'settings', to: '/settings' }],
  },
];
