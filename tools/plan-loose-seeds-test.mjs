/**
 * 计划宽松解析的回归验证（走真实 planWithModel，不打桩内部函数）。
 *
 * 线上真例（任务 t-mxsh66fc-2，2026-12-18）：追问规划时模型没给 JSON，
 * 而是用 markdown 加粗列出了「要确认的点」，宽松解析把 **加粗问句** 当成步骤标题，
 * 产出 "*标记「待教师确认」**：" 这种碎片，前端工作计划视图跟着乱。
 *
 * 用一个吐出固定文本的假 provider 驱动 planWithModel，断言真实产出链上的
 * extractJson（null）→ seedsFromText → seedsToSteps 三段结果。
 *
 * 用法：node tools/plan-loose-seeds-test.mjs
 */
import { planWithModel } from '../agent-runtime/src/core/planner-model.ts';

let pass = 0;
const fails = [];
function ok(cond, name) {
  if (cond) pass += 1;
  else fails.push(name);
}

/** 假 provider：stream 原样吐出给定文本，模拟模型规划阶段给了自然语言而非 JSON */
function stubProvider(text) {
  return {
    capabilities: ['reasoning.long'],
    async *stream() {
      yield { type: 'delta', text };
      yield { type: 'done', reason: 'stop' };
    },
  };
}

const input = {
  platform: 'teaching',
  intent: 'general-task',
  prompt: '用知识库生成一份高质量、可复用的中职人工智能教案',
  user: { name: '教师', role: 'teacher' },
  sandbox: 'workspace',
  kbBaseIds: [],
  attachments: [],
  materials: [],
  maxSteps: 8,
};

async function planFrom(text) {
  return planWithModel({
    provider: stubProvider(text),
    capability: 'reasoning.long',
    input,
    maxSteps: 8,
  });
}

// ---- 1. 线上真例全文：碎片标题一个都不许出现 ----
const realModelOutput = [
  '开工前先对齐三处口径，避免整份教案返工：',
  '**标记「待教师确认」**：',
  '- 第一章的具体章名（常见为“人工智能概述 / 人工智能的起源与发展 / 走进人工智能”），这直接决定内容边界与案例选取；',
  '- 第 2 条“了解现状”指的是**岗课赛证**中的哪一侧（我按“竞赛+职业技能等级证书”两侧取证，范围取自 kb-comp…',
  '--',
  '如果以上默认成立，我将按此继续。',
].join('\n');

const real = await planFrom(realModelOutput);
const titles = real.steps.map((s) => s.title);
ok(titles.length > 0, '真实输出仍能取出步骤');
for (const t of titles) {
  ok(!t.includes('**'), '标题无 ** 残留：' + t);
  ok(!/[*#>`_]/.test(t), '标题无 markdown 记号：' + t);
  ok(!/[：:]\s*$/.test(t), '标题不带尾冒号：' + t);
  ok(t.length >= 4, '标题不是 -- 残屑：' + t);
}
ok(!titles.some((t) => t.includes('待教师确认')), '待教师确认问句不进计划（原 bug 的碎片标题）');
// 问句行（以问号结尾）不得成为步骤
const withQuestion = await planFrom('- 第一章章名用哪个？\n- 定学情与重难点');
ok(!withQuestion.steps.some((s) => s.title.includes('章名用哪个')), '问号问句不作为步骤');

// ---- 2. 规范编号步骤（带 markdown 强调）仍识别，标题被清理 ----
const clean = await planFrom('1. **第一步**：查课程标准\n2. 定学情与重难点\n3. 产出 45 分钟 BOPPPS 教案');
const ct = clean.steps.map((s) => s.title);
ok(ct.length === 3, '三条编号步骤都识别，实得 ' + ct.length);
ok(ct[0] === '第一步：查课程标准', '加粗被清掉：' + ct[0]);
ok(ct[1] === '定学情与重难点', '普通步骤标题不变：' + ct[1]);

// ---- 3. 围栏 JSON 仍优先走 normalizePlan，不被宽松解析抢走 ----
const fenced = '说明\n```json\n{"steps":[{"title":"检索课程标准","acceptance":"有来源","kind":"search"}]}\n```';
const fj = await planFrom(fenced);
ok(fj.steps.length === 1 && fj.steps[0].title === '检索课程标准', '围栏 JSON 走 normalizePlan：' + JSON.stringify(fj.steps[0]?.title));
ok(fj.steps[0].kind === 'search', 'JSON 步骤保留 kind=search');

console.log(`\nplan-loose-seeds: ${pass} passed, ${fails.length} failed`);
if (fails.length) {
  for (const f of fails) console.log('  FAIL ' + f);
  process.exit(1);
}