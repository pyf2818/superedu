/**
 * 意图标签：把用户指令归到一个稳定的枚举值上，供接口字段、界面预设与审计统计使用。
 * 它只做「贴标签」，不生成计划、不挑选工具、不产出任何内容——计划与工具选择一律由模型决定。
 */
const INTENT_RULES: Array<{ intent: string; platform?: string; keywords: string[] }> = [
  { intent: 'tutor-guard', platform: 'study', keywords: ['代写', '直接给我答案', '帮我写完', '替我写', '帮我做作业'] },
  { intent: 'lesson-plan', platform: 'teaching', keywords: ['教案', '备课', '教学设计', '一节课'] },
  { intent: 'worksheet', platform: 'teaching', keywords: ['练习', '试题', '作业', '任务单'] },
  { intent: 'courseware', platform: 'teaching', keywords: ['课件', '网页', '动画', '可视化', '演示'] },
  { intent: 'outbound', platform: 'office', keywords: ['报送', '对外提交', '提交到', '上报', '发送给', '上传到平台'] },
  { intent: 'office-computer', platform: 'office', keywords: ['操作电脑', '电脑控制', '驾驶舱', 'computer.plan', '自动操作', '帮我点'] },
  { intent: 'doc', platform: 'office', keywords: ['通知', '公文', '纪要', '汇报', '文件'] },
  { intent: 'sheet', platform: 'office', keywords: ['表格', '汇总', '统计', '核对', '报名表'] },
  { intent: 'competition-digest', platform: 'competition', keywords: ['赛项', '赛程', '竞赛', '报名时间', '规程'] },
  { intent: 'explain', platform: 'study', keywords: ['讲解', '不懂', '为什么', '怎么理解', '例题', '动画', '可视化'] },
  { intent: 'tutor-qa', platform: 'study', keywords: ['答疑', '哪里错', '报错', '不通过', '怎么做', '如何'] },
  { intent: 'general-task', platform: 'general', keywords: ['整理', '说明', '清单', '总结', '改写', '看看'] },
  { intent: 'tutor-materials', platform: 'study', keywords: ['我的资料', '上传的资料', '复习提纲', '整理笔记'] },
];

export function detectIntent(platform: string, prompt: string): string {
  const matched = INTENT_RULES.find((r) => (!r.platform || r.platform === platform) && r.keywords.some((k) => prompt.includes(k)));
  if (matched) return matched.intent;
  // 没命中业务关键词就贴通用标签：意图只是提示，不该把「你是谁」也框成教案任务——
  // 要不要备课/起草，由模型按用户原话决定
  return 'general-task';
}

/** 供接口/SDK 展示「本平台支持哪些意图」，与 detectIntent 同源，避免前后端各维护一份 */
export function knownIntents(platform: string): string[] {
  const fromRules = INTENT_RULES.filter((r) => !r.platform || r.platform === platform).map((r) => r.intent);
  return [...new Set([...fromRules, detectIntent(platform, '')])];
}