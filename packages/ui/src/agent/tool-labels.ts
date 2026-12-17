/**
 * 工具行的中文名与图标：让「执行过程」读起来是人话，而不是裸英文 API 名。
 * 名称与 agent-runtime/src/tools/catalog.ts 的 LABEL_OVERRIDE 同一批工具，前端只展示不判权限。
 */
import type { IconName } from '../icons/icon-paths.ts';

const TOOL_META: Record<string, { label: string; icon: IconName }> = {
  'kb.search': { label: '检索资讯', icon: 'search' },
  'fs.read': { label: '读文件', icon: 'doc' },
  'fs.write': { label: '写文件', icon: 'doc' },
  'fs.edit': { label: '改文件', icon: 'nib' },
  'fs.list': { label: '列目录', icon: 'folder' },
  'fs.locate': { label: '找文件', icon: 'search' },
  'doc.write': { label: '生成文稿', icon: 'doc' },
  'page.build': { label: '生成课件', icon: 'monitor' },
  'explain.build': { label: '生成动画', icon: 'play' },
  'visual.build': { label: '生成 3D 课件', icon: 'grid' },
  'sheet.read': { label: '读表格', icon: 'chart' },
  'sheet.transform': { label: '汇总表格', icon: 'chart' },
  'sheet.verify': { label: '核对表格', icon: 'check' },
  'office.read': { label: '读 Office', icon: 'doc' },
  'office.export': { label: '导出文档', icon: 'download' },
  'outbound.prepare': { label: '待提交清单', icon: 'clipboard' },
  'outbound.submit': { label: '对外提交', icon: 'send' },
  'comp.sources': { label: '列信息源', icon: 'globe' },
  'comp.collect': { label: '采集赛事信息', icon: 'download' },
  'comp.timeline': { label: '生成赛程时间轴', icon: 'tasks' },
  'memory.save': { label: '记一条记忆', icon: 'bookmark' },
  'memory.search': { label: '检索记忆', icon: 'search' },
  'memory.forget': { label: '删除记忆', icon: 'trash' },
  'image.generate': { label: '生成图片', icon: 'grid' },
  'web.fetch': { label: '抓取网页', icon: 'globe' },
  'browser.fill': { label: '网页填表', icon: 'monitor' },
  'browser.submit': { label: '提交表单', icon: 'send' },
  'computer.execute': { label: '桌面动作', icon: 'monitor' },
  'computer.observe': { label: '观察屏幕', icon: 'search' },
  'computer.screen': { label: '截屏', icon: 'grid' },
  TaskUpdate: { label: '更新任务', icon: 'tasks' },
  TaskCreate: { label: '新建任务', icon: 'tasks' },
  TaskList: { label: '任务清单', icon: 'tasks' },
  TodoWrite: { label: '更新任务', icon: 'tasks' },
  Bash: { label: '执行命令', icon: 'sliders' },
  Read: { label: '读文件', icon: 'doc' },
  Write: { label: '写文件', icon: 'doc' },
  Edit: { label: '改文件', icon: 'nib' },
  Glob: { label: '找文件', icon: 'search' },
  Grep: { label: '搜内容', icon: 'search' },
  WebSearch: { label: '检索资讯', icon: 'search' },
  WebFetch: { label: '抓取网页', icon: 'globe' },
  ToolSearch: { label: '找工具', icon: 'search' },
};

export function toolLabel(name: string): string {
  return TOOL_META[name]?.label ?? name;
}

export function toolIcon(name: string): IconName {
  return TOOL_META[name]?.icon ?? 'sliders';
}

/** 产物类型 → 图标 */
const ARTIFACT_ICONS: Record<string, IconName> = {
  'lesson-plan': 'book', courseware: 'monitor', animation: 'play', worksheet: 'clipboard',
  exam: 'clipboard', doc: 'doc', sheet: 'chart', slides: 'monitor', chart: 'chart', timeline: 'tasks',
};

export function artifactIcon(type: string): IconName {
  return ARTIFACT_ICONS[type] ?? 'clipboard';
}
