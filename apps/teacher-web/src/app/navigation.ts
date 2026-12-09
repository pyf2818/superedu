/** 教师端一级导航：结构对齐产品设计的「四大 Agent 平台 + 广场 + 任务/知识库/设置」 */
import type { NavGroupShape } from '@superedu/ui';

export const brand = { mark: '教', name: '教学工作站 · 教师端', badge: 'AI' };

export const navGroups: NavGroupShape[] = [
  {
    key: 'main',
    label: '工作区',
    items: [
      { key: 'home', label: '新建任务', icon: 'nib', to: '/' },
      { key: 'teaching', label: '教学对话', icon: 'book', to: '/teaching' },
      { key: 'office', label: '办公对话', icon: 'clipboard', to: '/office', badge: '3' },
      { key: 'cockpit', label: '执行与审计', icon: 'monitor', to: '/cockpit' },
      { key: 'competition', label: '竞赛对话', icon: 'trophy', to: '/competition' },
      { key: 'plaza', label: '用户广场', icon: 'globe', to: '/plaza' },
    ],
  },
  {
    key: 'resources',
    label: '资源',
    collapsible: true,
    items: [
      { key: 'knowledge', label: '我的知识库', icon: 'folder', to: '/knowledge' },
      { key: 'materials', label: '我的资料', icon: 'grid', to: '/materials' },
      { key: 'practice', label: '练习与题库', icon: 'clipboard', to: '/practice' },
      { key: 'artifacts', label: '产物中心', icon: 'grid', to: '/artifacts' },
      { key: 'tasks', label: '任务与空间', icon: 'tasks', to: '/tasks' },
    ],
  },
  {
    key: 'extensions',
    label: '技能 · 专家 · 连接器',
    collapsible: true,
    items: [
      { key: 'skills', label: '技能广场', icon: 'lightbulb', to: '/skills' },
      { key: 'experts', label: '专家中心', icon: 'user', to: '/experts' },
      { key: 'connectors', label: '连接器', icon: 'globe', to: '/connectors' },
    ],
  },
  {
    key: 'system',
    label: '系统',
    items: [{ key: 'settings', label: '设置', icon: 'settings', to: '/settings' }],
  },
];
