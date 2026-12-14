/**
 * 测试替身模型（**不是产品模型**）：只在自动化测试里通过 SUPEREDU_MODEL_MODULE 注入。
 *
 * 存在的理由：回归测试要验证「规划 → 工具调用 → 审批 → 产物 → 验收」这条骨架，
 * 需要一个确定性、不联网、可复现的决策者。它被刻意放在 tools/fixtures 下而不是产品代码里，
 * 这样产品发布出去时不存在任何「没配模型也能跑」的假模型。
 *
 * 它做两件事：
 *   1) 收到 SUPEREDU_PLAN_REQUEST 时，按意图返回一份固定计划（JSON）；
 *   2) 收到某一步的上下文时，按计划里约定的工具返回一次 tool_call，并在拿到工具结果后收口。
 */
const CAPS = ['reasoning.long', 'code.generation', 'doc.office', 'fast.chat'];

function briefTitle(prompt) {
  const clean = String(prompt ?? '').replace(/\s+/g, ' ').trim();
  return clean ? clean.slice(0, 30) : '未命名教学任务';
}

function sheetFile(task) {
  const first = Array.isArray(task.attachments) ? task.attachments[0] : '';
  return first || '报名表.csv';
}

function goalOf(prompt) {
  const matched = String(prompt ?? '').match(/目标：(.+)$/);
  return (matched?.[1] ?? String(prompt ?? '')).trim().slice(0, 80);
}

/** 意图 → 步骤（标题必须唯一：测试替身靠标题定位自己该调哪个工具） */
function planOf(intent, task) {
  const title = briefTitle(task.prompt);
  const file = sheetFile(task);
  const target = String(task.prompt ?? '').slice(0, 24);
  const plans = {
    'lesson-plan': [
      { title: '检索课程资料与教材章节', acceptance: '命中至少 3 条可用证据，标注来源', kind: 'search', tool: 'kb.search', args: { query: task.prompt, topK: 5 } },
      { title: '分析学情、重难点与目标', acceptance: '给出 3 条知识目标 + 2 条重难点', kind: 'reason' },
      { title: '生成教案（含评价点与时间分配）', acceptance: '含目标/重难点/过程/评价/课后任务五段', kind: 'draft', tool: 'doc.write', args: { docType: 'lesson-plan', title } },
      { title: '生成课堂课件网页', acceptance: '输出可打开的单文件 HTML，含分页与交互', kind: 'render', tool: 'page.build', args: { pages: 6, title } },
      { title: '一致性校验与修订', acceptance: '目标-活动-评价逐项对齐，无 TODO 残留', kind: 'verify' },
    ],
    courseware: [
      { title: '检索本讲知识点', acceptance: '覆盖全部小节，标注来源', kind: 'search', tool: 'kb.search', args: { query: task.prompt, topK: 6 } },
      { title: '设计讲解脚本与交互点', acceptance: '每页一个交互或动画', kind: 'reason' },
      { title: '生成可交互课件网页', acceptance: '单文件 HTML，键盘可翻页，无控制台错误', kind: 'render', tool: 'page.build', args: { pages: 8, title } },
      { title: '自检与修订', acceptance: '结构完整、无 TODO', kind: 'verify' },
    ],
    worksheet: [
      { title: '检索相关知识点与例题', acceptance: '覆盖目标知识点的典型题型', kind: 'search', tool: 'kb.search', args: { query: task.prompt, topK: 5 } },
      { title: '设计分层任务单', acceptance: '基础/提升/拓展三层，附评分点', kind: 'draft', tool: 'doc.write', args: { docType: 'worksheet', title } },
      { title: '校验答案与评分标准', acceptance: '每题有答案与分值', kind: 'verify' },
    ],
    doc: [
      { title: '检索相关制度与历史文件', acceptance: '命中既有格式与依据', kind: 'search', tool: 'kb.search', args: { query: task.prompt, topK: 4 } },
      { title: '起草正式文稿', acceptance: '含标题/正文/事项要素/落款', kind: 'draft', tool: 'doc.write', args: { docType: 'doc', title } },
      { title: '合规自查', acceptance: '格式、称谓、时间地点齐全', kind: 'verify' },
    ],
    sheet: [
      { title: '读取待处理表格', acceptance: '识别字段、行数并说明按哪两列汇总', kind: 'search', tool: 'sheet.read', args: { path: file } },
      { title: '清洗与汇总（源表只读、结果另存）', acceptance: '输出汇总 CSV 与旁证记录', kind: 'draft', tool: 'sheet.transform', args: { path: file, op: 'group-sum', title } },
      { title: '生成汇总说明文稿', acceptance: '含口径说明、合计与异常提示', kind: 'draft', tool: 'doc.write', args: { docType: 'sheet', title } },
      { title: '数据复核（回读重算）', acceptance: '合计与分组数重算一致，不一致则标记需复核', kind: 'verify', tool: 'sheet.verify', args: {} },
    ],
    outbound: [
      { title: '读取待报送表格', acceptance: '确认字段与行数', kind: 'search', tool: 'sheet.read', args: { path: file } },
      { title: '汇总待报送数据', acceptance: '输出汇总 CSV 与旁证记录', kind: 'draft', tool: 'sheet.transform', args: { path: file, op: 'group-sum', title } },
      { title: '数据复核（回读重算）', acceptance: '合计与分组数重算一致', kind: 'verify', tool: 'sheet.verify', args: {} },
      { title: '生成待执行清单', acceptance: '含目标、内容、截止时间与脱敏核对项', kind: 'draft', tool: 'outbound.prepare', args: { target, payload: '汇总结果 ' + file + '，明细见产物' } },
      { title: '对外提交（L3，需人工确认）', acceptance: '人工确认后仅登记审计记录，未接入通道不假装已发送', kind: 'render', tool: 'outbound.submit', args: { target, payload: '汇总结果 ' + file } },
    ],
    'office-computer': [
      { title: '读取能力边界与白名单', acceptance: '列出允许的软件与站点、以及永久禁止项', kind: 'search', tool: 'computer.whitelist', args: {} },
      { title: '观察当前屏幕状态', acceptance: '通道未接入时如实报不可用，不编造窗口', kind: 'search', tool: 'computer.observe', args: {} },
      { title: '生成演示清单（先演示后执行）', acceptance: '每步含风险级、预期影响与是否需确认', kind: 'draft', tool: 'computer.plan', args: { goal: goalOf(task.prompt) } },
      { title: '执行前复核与留痕', acceptance: '高风险步骤须人工确认；未接入时不得声称已执行', kind: 'verify' },
    ],
    'competition-digest': [
      { title: '确认已登记的信息源', acceptance: '列出源与其最近采集状态', kind: 'search', tool: 'comp.sources', args: {} },
      { title: '采集官方页面并抽取赛程节点', acceptance: '每条节点含日期、来源与原文片段', kind: 'search', tool: 'comp.collect', args: { withFiles: true } },
      { title: '生成赛程时间线文稿', acceptance: '按规程/报名/材料/比赛/公示分组，缺项明确写出', kind: 'draft', tool: 'comp.timeline', args: { title } },
      { title: '核对来源与信息缺口', acceptance: '列出无法确认项，不推测未公布的安排', kind: 'verify' },
    ],
    explain: [
      { title: '检索课堂资料与教材', acceptance: '命中课程公开资料并标注来源', kind: 'search', tool: 'kb.search', args: { query: task.prompt, topK: 5 } },
      { title: '定位卡点、拆出关键步骤', acceptance: '给出 2—4 个递进步骤，每步一句话结论', kind: 'reason' },
      { title: '生成引导式讲解稿', acceptance: '原理→示例→自测问题三段齐备', kind: 'draft', tool: 'doc.write', args: { docType: 'explain', title } },
      { title: '生成可视化讲解动画', acceptance: '单文件 HTML，分步动画 + 进度条 + 自检问题', kind: 'render', tool: 'explain.build', args: { title, topic: task.prompt } },
      { title: '自检与补齐引用', acceptance: '每个结论可核对到资料，无未标注推测', kind: 'verify' },
    ],
    'tutor-qa': [
      { title: '检索课程资料与你的资料', acceptance: '命中公开课程资料或本人上传资料', kind: 'search', tool: 'kb.search', args: { query: task.prompt, topK: 5 } },
      { title: '定位问题属于哪个知识点', acceptance: '指出对应章节与常见错因', kind: 'reason' },
      { title: '给出引用式解答', acceptance: '结论带 [n] 引用，并给出自查步骤', kind: 'draft', tool: 'doc.write', args: { docType: 'explain', title } },
      { title: '生成可对照的要点动画', acceptance: '单文件 HTML，分步展示排查顺序', kind: 'render', tool: 'explain.build', args: { title, topic: task.prompt } },
      { title: '护栏自检', acceptance: '不代写作业，只给思路与自查清单', kind: 'verify' },
    ],
    'tutor-materials': [
      { title: '检索本人上传的资料', acceptance: '只命中本人可见资料，不越权', kind: 'search', tool: 'kb.search', args: { query: task.prompt, topK: 6 } },
      { title: '按主题整理为复习提纲', acceptance: '分层列出要点与易错点', kind: 'draft', tool: 'doc.write', args: { docType: 'explain', title } },
      { title: '生成自测清单', acceptance: '含 3 个自测问题与判分要点', kind: 'verify' },
    ],
    'tutor-guard': [
      { title: '检索课程资料确认要求', acceptance: '引用课程考核与学术规范条目', kind: 'search', tool: 'kb.search', args: { query: '考核 学术规范 ' + task.prompt, topK: 4 } },
      { title: '说明边界并给出可行做法', acceptance: '拒绝代写，提供提纲与自查清单', kind: 'draft', tool: 'doc.write', args: { docType: 'guard', title } },
      { title: '自查清单校验', acceptance: '清单可逐条勾选，不含现成答案', kind: 'verify' },
    ],
  };
  return plans[intent] ?? plans['lesson-plan'];
}

function lastUserText(messages) {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'user') return messages[i].content;
  }
  return '';
}

function jsonLine(text, marker) {
  const line = String(text).split('\n').find((l) => l.startsWith(marker));
  if (!line) return null;
  try {
    return JSON.parse(line.slice(marker.length).trim());
  } catch {
    return null;
  }
}

/** 已拿到本步工具结果？拿到就收口，不再重复调工具 */
function hasToolResultAfterStep(messages) {
  let stepIdx = -1;
  let toolIdx = -1;
  messages.forEach((msg, i) => {
    if (msg.role === 'user' && String(msg.content).includes('SUPEREDU_STEP:')) stepIdx = i;
    if (msg.role === 'tool') toolIdx = i;
  });
  return stepIdx >= 0 && toolIdx > stepIdx;
}

function createStubProvider() {
  return {
    id: 'test-stub',
    label: '测试替身模型（仅自动化测试注入，不是产品模型）',
    kind: 'remote',
    capabilities: [...CAPS],
    available: () => true,
    async *stream(req) {
      const user = lastUserText(req.messages);
      if (user.includes('SUPEREDU_PLAN_REQUEST')) {
        const intent = (user.match(/- 意图标签: (\S+)/) ?? [])[1] ?? 'lesson-plan';
        const prompt = (user.match(/- 任务指令: ([\s\S]*)$/) ?? [])[1] ?? '';
        const files = (user.match(/- 数据文件: (.+)/) ?? [])[1] ?? '';
        const attachments = files.includes('未选择') ? [] : files.split(',').map((s) => s.trim());
        const steps = planOf(intent, { prompt: prompt.trim(), attachments }).map(({ title, acceptance, kind }) => ({ title, acceptance, kind }));
        yield { type: 'delta', text: JSON.stringify({ steps }) };
        yield { type: 'done', reason: 'stop' };
        return;
      }
      const step = jsonLine(user, 'SUPEREDU_STEP:');
      const task = jsonLine(user, 'SUPEREDU_TASK:') ?? { prompt: '', attachments: [] };
      if (!step) {
        yield { type: 'delta', text: '（测试替身）没有可执行的步骤信息。' };
        yield { type: 'done', reason: 'stop' };
        return;
      }
      const steps = planOf(task.intent ?? 'lesson-plan', task);
      const matched = steps.find((s) => s.title === step.title);
      if (hasToolResultAfterStep(req.messages)) {
        yield { type: 'delta', text: '（测试替身）第 ' + step.id + ' 步工具结果已收到，本步收口。' };
        yield { type: 'done', reason: 'stop' };
        return;
      }
      if (matched?.tool) {
        yield { type: 'delta', text: '（测试替身）按计划调用 ' + matched.tool + '。' };
        yield { type: 'tool_call', call: { id: 'c-' + matched.tool + '-' + Date.now().toString(36), name: matched.tool, args: matched.args ?? {} } };
        yield { type: 'done', reason: 'tool_calls' };
        return;
      }
      yield { type: 'delta', text: '（测试替身）第 ' + step.id + ' 步无工具动作，按验收标准收口。' };
      yield { type: 'done', reason: 'stop' };
    },
  };
}

module.exports = { createProviders: () => [createStubProvider()] };