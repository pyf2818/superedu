/** 知识库分区定义与文案：从视图里抽出来，避免一个文件里堆满说明文字 */
import type { IconName } from '@superedu/ui';

export type SectionKey = 'all' | 'uploads' | 'artifacts' | 'searchable' | 'graph' | 'curriculum' | 'favorite' | 'trash';

export const SECTIONS: Array<{ key: SectionKey; label: string; icon: IconName }> = [
  { key: 'all', label: '全部资料', icon: 'folder' },
  { key: 'uploads', label: '我上传的', icon: 'doc' },
  { key: 'artifacts', label: 'Agent 产物', icon: 'tasks' },
  { key: 'searchable', label: '已入检索', icon: 'book' },
  { key: 'graph', label: '知识图谱', icon: 'globe' },
  { key: 'curriculum', label: '专业与课程', icon: 'grid' },
  { key: 'favorite', label: '收藏', icon: 'star' },
  { key: 'trash', label: '回收站', icon: 'trash' },
];

export function subtitleOf(section: SectionKey): string {
  if (section === 'curriculum') return '专业 → 课程 → 课时，发布后学生端可见';
  if (section === 'graph') return '已入检索的资料按关键词连成一张图；点任一知识点，右侧打开它的完整内容';
  if (section === 'searchable') return '已抽取正文并切块的资料，学生端与学生 Agent 都能检索到';
  if (section === 'artifacts') return 'Agent 跑任务时写进工作区的文件，自动归到这里';
  if (section === 'trash') return '删除的资料可还原，彻底删除后不可恢复';
  return '上传、导出、检索与产物都在这里；点条目可预览';
}

export function emptyTextOf(section: SectionKey, keyword: string): string {
  if (keyword) return '没有匹配「' + keyword + '」的资料';
  if (section === 'artifacts') return '还没有 Agent 产物。跑一次任务，产物会自动出现在这里。';
  if (section === 'searchable') return '还没有资料加入检索库。选一份文本或 Office 文档，点「加入检索」。';
  if (section === 'trash') return '回收站是空的';
  return '还没有资料。用左侧「上传资料」把第一份放进来。';
}