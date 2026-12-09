/** 计划器：由意图生成「可验证」的步骤序列。M1 为规则路由，M2 起叠加模型规划。 */
import type { RuntimePlanStep, StepHint, TaskInput } from './types.ts';
import { officeComputerSeeds } from './plan-computer.ts';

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
  { intent: 'tutor-materials', platform: 'study', keywords: ['我的资料', '上传的资料', '复习提纲', '整理笔记'] },
];

export function detectIntent(platform: string, prompt: string): string {
  const matched = INTENT_RULES.find((r) => (!r.platform || r.platform === platform) && r.keywords.some((k) => prompt.includes(k)));
  if (matched) return matched.intent;
  return platform === 'study' ? 'explain' : platform === 'office' ? 'doc' : platform === 'competition' ? 'competition-digest' : 'lesson-plan';
}

/** 供接口/SDK 展示「本平台支持哪些意图」，与 detectIntent 同源，避免前后端各维护一份 */
export function knownIntents(platform: string): string[] {
  const fromRules = INTENT_RULES.filter((r) => !r.platform || r.platform === platform).map((r) => r.intent);
  return [...new Set([...fromRules, detectIntent(platform, '')])];
}

interface StepSeed { title: string; acceptance: string; kind: RuntimePlanStep['kind']; hint?: StepHint }

/** 产物标题取任务指令前 30 字，保证离线与在线模型下都产出「可辨认属于哪次任务」的文件名 */
function briefTitle(input: TaskInput): string {
  const clean = input.prompt.replace(/\s+/g, ' ').trim();
  return clean ? clean.slice(0, 30) : '未命名教学任务';
}

/** 表格类任务必须绑定用户选中的数据文件：优先附件列表首项，未选择时回退到示例文件并由工具给出可读报错 */
function sheetFile(input: TaskInput): string {
  return input.attachments?.[0] ?? '报名表.csv';
}

const TEMPLATES: Record<string, (input: TaskInput) => StepSeed[]> = {
  'lesson-plan': (i) => [
    { title: '检索课程资料与教材章节', acceptance: '命中至少 3 条可用证据，标注来源', kind: 'search', hint: { tool: 'kb.search', args: { query: i.prompt, topK: 5 } } },
    { title: '分析学情、重难点与目标', acceptance: '给出 3 条知识目标 + 2 条重难点', kind: 'reason' },
    { title: '生成教案（含评价点与时间分配）', acceptance: '含目标/重难点/过程/评价/课后任务五段', kind: 'draft', hint: { tool: 'doc.write', args: { docType: 'lesson-plan', title: briefTitle(i), prompt: i.prompt } } },
    { title: '生成课堂课件网页', acceptance: '输出可打开的单文件 HTML，含分页与交互', kind: 'render', hint: { tool: 'page.build', args: { pages: 6, title: briefTitle(i) } } },
    { title: '一致性校验与修订', acceptance: '目标-活动-评价逐项对齐，无 TODO 残留', kind: 'verify' },
  ],
  courseware: (i) => [
    { title: '检索本讲知识点', acceptance: '覆盖全部小节，标注来源', kind: 'search', hint: { tool: 'kb.search', args: { query: i.prompt, topK: 6 } } },
    { title: '设计讲解脚本与交互点', acceptance: '每页一个交互或动画', kind: 'reason' },
    { title: '生成可交互课件网页', acceptance: '单文件 HTML，键盘可翻页，无控制台错误', kind: 'render', hint: { tool: 'page.build', args: { pages: 8, title: briefTitle(i) } } },
    { title: '自检与修订', acceptance: '结构完整、无 TODO', kind: 'verify' },
  ],
  worksheet: (i) => [
    { title: '检索相关知识点与例题', acceptance: '覆盖目标知识点的典型题型', kind: 'search', hint: { tool: 'kb.search', args: { query: i.prompt, topK: 5 } } },
    { title: '设计分层任务单', acceptance: '基础/提升/拓展三层，附评分点', kind: 'draft', hint: { tool: 'doc.write', args: { docType: 'worksheet', title: briefTitle(i), prompt: i.prompt } } },
    { title: '校验答案与评分标准', acceptance: '每题有答案与分值', kind: 'verify' },
  ],
  doc: (i) => [
    { title: '检索相关制度与历史文件', acceptance: '命中既有格式与依据', kind: 'search', hint: { tool: 'kb.search', args: { query: i.prompt, topK: 4 } } },
    { title: '起草正式文稿', acceptance: '含标题/正文/事项要素/落款', kind: 'draft', hint: { tool: 'doc.write', args: { docType: 'doc', title: briefTitle(i), prompt: i.prompt } } },
    { title: '合规自查', acceptance: '格式、称谓、时间地点齐全', kind: 'verify' },
  ],
  sheet: (i) => [
    { title: '读取待处理表格', acceptance: '识别字段、行数并说明按哪两列汇总', kind: 'search', hint: { tool: 'sheet.read', args: { path: sheetFile(i) } } },
    { title: '清洗与汇总（源表只读、结果另存）', acceptance: '输出汇总 CSV 与旁证记录', kind: 'draft', hint: { tool: 'sheet.transform', args: { path: sheetFile(i), op: 'group-sum', title: briefTitle(i) } } },
    { title: '生成汇总说明文稿', acceptance: '含口径说明、合计与异常提示', kind: 'draft', hint: { tool: 'doc.write', args: { docType: 'sheet', title: briefTitle(i), prompt: i.prompt } } },
    { title: '数据复核（回读重算）', acceptance: '合计与分组数重算一致，不一致则标记需复核', kind: 'verify', hint: { tool: 'sheet.verify', args: {} } },
  ],
  outbound: (i) => [
    { title: '读取待报送表格', acceptance: '确认字段与行数', kind: 'search', hint: { tool: 'sheet.read', args: { path: sheetFile(i) } } },
    { title: '汇总待报送数据', acceptance: '输出汇总 CSV 与旁证记录', kind: 'draft', hint: { tool: 'sheet.transform', args: { path: sheetFile(i), op: 'group-sum', title: briefTitle(i) } } },
    { title: '数据复核（回读重算）', acceptance: '合计与分组数重算一致', kind: 'verify', hint: { tool: 'sheet.verify', args: {} } },
    { title: '生成待执行清单', acceptance: '含目标、内容、截止时间与脱敏核对项', kind: 'draft', hint: { tool: 'outbound.prepare', args: { target: i.prompt.slice(0, 24), payload: '汇总结果 ' + sheetFile(i) + '，明细见产物' } } },
    { title: '对外提交（L3，需人工确认）', acceptance: '人工确认后仅登记审计记录，未接入通道不假装已发送', kind: 'render', hint: { tool: 'outbound.submit', args: { target: i.prompt.slice(0, 24), payload: '汇总结果 ' + sheetFile(i) } } },
  ],
  'office-computer': officeComputerSeeds,
  'competition-digest': (i) => [
    { title: '确认已登记的信息源', acceptance: '列出源与其最近采集状态', kind: 'search', hint: { tool: 'comp.sources', args: {} } },
    { title: '采集官方页面并抽取赛程节点', acceptance: '每条节点含日期、来源与原文片段', kind: 'search', hint: { tool: 'comp.collect', args: { withFiles: true } } },
    { title: '生成赛程时间线文稿', acceptance: '按规程/报名/材料/比赛/公示分组，缺项明确写出', kind: 'draft', hint: { tool: 'comp.timeline', args: { title: briefTitle(i) } } },
    { title: '核对来源与信息缺口', acceptance: '列出无法确认项，不推测未公布的安排', kind: 'verify' },
  ],
  explain: (i) => [
    { title: '检索课堂资料与教材', acceptance: '命中课程公开资料并标注来源', kind: 'search', hint: { tool: 'kb.search', args: { query: i.prompt, topK: 5 } } },
    { title: '定位卡点、拆出关键步骤', acceptance: '给出 2—4 个递进步骤，每步一句话结论', kind: 'reason' },
    { title: '生成引导式讲解稿', acceptance: '原理→示例→自测问题三段齐备', kind: 'draft', hint: { tool: 'doc.write', args: { docType: 'explain', title: briefTitle(i), prompt: i.prompt } } },
    { title: '生成可视化讲解动画', acceptance: '单文件 HTML，分步动画 + 进度条 + 自检问题', kind: 'render', hint: { tool: 'explain.build', args: { title: briefTitle(i), topic: i.prompt } } },
    { title: '自检与补齐引用', acceptance: '每个结论可核对到资料，无未标注推测', kind: 'verify' },
  ],
  'tutor-qa': (i) => [
    { title: '检索课程资料与你的资料', acceptance: '命中公开课程资料或本人上传资料', kind: 'search', hint: { tool: 'kb.search', args: { query: i.prompt, topK: 5 } } },
    { title: '定位问题属于哪个知识点', acceptance: '指出对应章节与常见错因', kind: 'reason' },
    { title: '给出引用式解答', acceptance: '结论带 [n] 引用，并给出自查步骤', kind: 'draft', hint: { tool: 'doc.write', args: { docType: 'explain', title: briefTitle(i), prompt: i.prompt } } },
    { title: '生成可对照的要点动画', acceptance: '单文件 HTML，分步展示排查顺序', kind: 'render', hint: { tool: 'explain.build', args: { title: briefTitle(i), topic: i.prompt } } },
    { title: '护栏自检', acceptance: '不代写作业，只给思路与自查清单', kind: 'verify' },
  ],
  'tutor-materials': (i) => [
    { title: '检索本人上传的资料', acceptance: '只命中本人可见资料，不越权', kind: 'search', hint: { tool: 'kb.search', args: { query: i.prompt, topK: 6 } } },
    { title: '按主题整理为复习提纲', acceptance: '分层列出要点与易错点', kind: 'draft', hint: { tool: 'doc.write', args: { docType: 'explain', title: briefTitle(i), prompt: i.prompt } } },
    { title: '生成自测清单', acceptance: '含 3 个自测问题与判分要点', kind: 'verify' },
  ],
  'tutor-guard': (i) => [
    { title: '检索课程资料确认要求', acceptance: '引用课程考核与学术规范条目', kind: 'search', hint: { tool: 'kb.search', args: { query: '考核 学术规范 ' + i.prompt, topK: 4 } } },
    { title: '说明边界并给出可行做法', acceptance: '拒绝代写，提供提纲与自查清单', kind: 'draft', hint: { tool: 'doc.write', args: { docType: 'guard', title: briefTitle(i), prompt: i.prompt } } },
    { title: '自查清单校验', acceptance: '清单可逐条勾选，不含现成答案', kind: 'verify' },
  ],
};

export function planFor(input: TaskInput): RuntimePlanStep[] {
  const template = TEMPLATES[input.intent] ?? TEMPLATES['lesson-plan']!;
  const seeds = template(input).slice(0, input.maxSteps ?? 8);
  return seeds.map((s, i) => ({ id: 's' + (i + 1), title: s.title, acceptance: s.acceptance, status: i === 0 ? 'doing' : 'todo', kind: s.kind, hint: s.hint }));
}
