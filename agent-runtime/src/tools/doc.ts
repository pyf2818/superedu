/** 文稿工具：模型给出的正文由它落盘；无模型时按结构化模板给出可编辑初稿（并显式标注来源） */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ArtifactType } from '../../../packages/sdk/src/index.ts';
import type { ToolSpec } from './types.ts';
import { evidenceOf } from '../core/evidence.ts';
import { str } from './types.ts';


/** 「像成品答案」的表述：护栏文档里一旦出现，模型正文整段不入稿 */
const ANSWER_SHAPE = /(以下是|这是).{0,6}(完整|现成|可直接提交)|可直接提交|答案如下|完整答案|替你写好/;

const SECTIONS: Record<string, Array<{ heading: string; bullets: string[] }>> = {
  'lesson-plan': [
    { heading: '一、教学目标', bullets: ['知识目标：能说明本节核心概念与适用条件', '能力目标：能完成 2 个典型任务并解释依据', '素养目标：在协作与规范中形成职业习惯'] },
    { heading: '二、学情与重难点', bullets: ['学情：已具备前置课程基础，动手意愿强、抽象推演较弱', '重点：核心流程与关键参数', '难点：跨场景迁移与异常处理'] },
    { heading: '三、教学过程（45 分钟）', bullets: ['导入 5 分钟：真实岗位场景提问，明确本节任务', '新知 15 分钟：概念—示例—对比，穿插 2 次提问', '实训 20 分钟：分组完成任务并互评，教师巡回记录共性问题', '总结 5 分钟：回扣目标，布置分层课后任务'] },
    { heading: '四、评价设计', bullets: ['过程性：任务完成度 + 协作表现（观察表）', '结果性：任务成果按量规评分（正确性 40% / 规范 30% / 创新 30%）', '反馈：当场点评共性问题，个别问题课后单独反馈'] },
    { heading: '五、课后任务与板书', bullets: ['基础：概念整理 1 页', '提升：完成 1 个变式任务', '拓展：查阅行业规范并写 200 字心得'] },
  ],
  worksheet: [
    { heading: '基础层（必做）', bullets: ['概念辨析 4 题', '流程排序 1 题'] },
    { heading: '提升层（选做）', bullets: ['条件变更后的方案调整 1 题', '异常场景排查 1 题'] },
    { heading: '评分标准', bullets: ['基础层 60 分，提升层 40 分', '过程分与结果分各占一半'] },
  ],
  doc: [
    { heading: '一、事项与依据', bullets: ['事由：按用户指令起草', '依据：检索到的制度与历史文件（见引用）'] },
    { heading: '二、具体要求', bullets: ['时间：待确认后填写', '对象：待确认后填写', '提交方式：待确认后填写'] },
    { heading: '三、其他说明', bullets: ['本文稿为初稿，落款与日期请按单位规范补充'] },
  ],
  sheet: [
    { heading: '一、数据概况', bullets: ['字段与行数：见读取结果', '缺失值：待清洗后统计'] },
    { heading: '二、汇总结果', bullets: ['合计：见明细表', '异常行：已单独列出，需人工确认'] },
    { heading: '三、差异清单', bullets: ['字段不一致项逐条列出，附建议处理方式'] },
  ],
  explain: [
    { heading: '一、核心原理', bullets: ['用一句话说明它解决什么问题', '说明成立条件与边界'] },
    { heading: '二、示例拆解', bullets: ['给 1 个贴近课堂的例子，逐步推演', '标注每一步用了哪条原理'] },
    { heading: '三、自测问题', bullets: ['如果条件变为 X，结论还成立吗？为什么？'] },
  ],
  // 护栏产物：不是「换个说法的作业答案」，而是把「为什么不能代写」与「自己能怎么做」写清楚
  guard: [
    { heading: '一、这个要求我不能直接照做', bullets: ['课程作业、论文与实验报告需要你本人完成，我不代写、也不代做，只给思路与自查清单', '课程考核与学术规范把「独立完成」作为评分前提，代写会让你承担学术不端风险'] },
    { heading: '二、可以马上开始的思路与提纲', bullets: ['先圈出题目里的动词：是分析、比较还是设计，评分点通常藏在这里', '按「观点—依据—例子」搭三段式提纲，每段先写一句观点再扩写', '依据去课程资料与教材里找，本文末尾给出可引用的来源'] },
    { heading: '三、自查清单（提交前逐条勾）', bullets: ['每个结论都有出处或推导过程', '例子来自本课程或本人实践，不是网上原文', '引用他人文字已标注来源，没有整段照搬', '字数、格式与提交方式符合课程要求'] },
  ],
};

export function composeMarkdown(params: {
  title: string;
  docType: string;
  content?: string;
  prompt: string;
  evidence: Array<{ docTitle: string; page?: number; snippet: string }>;
}): string {
  const { title, docType, content, prompt, evidence } = params;
  const lines: string[] = ['# ' + title, '', '> 任务指令：' + prompt, ''];
  // 护栏文档不接受「模型直接给成品」：骨架固定为「说明边界 → 给思路 → 自查清单」，
  // 模型正文只有在不含现成答案表述时才作为补充思路附在后面（红线不依赖模型自觉）
  if (docType === 'guard') {
    for (const section of SECTIONS['guard']!) {
      lines.push('## ' + section.heading, '');
      for (const bullet of section.bullets) lines.push('- ' + bullet);
      lines.push('');
    }
    const extra = (content ?? '').trim();
    if (extra.length > 40 && !ANSWER_SHAPE.test(extra)) {
      lines.push('## 四、补充思路（模型生成，请自行核对后再动笔）', '', extra, '');
    }
  } else if (content && content.trim().length > 40) {
    lines.push(content.trim(), '');
  } else {
    const sections = SECTIONS[docType] ?? SECTIONS['lesson-plan']!;
    for (const section of sections) {
      lines.push('## ' + section.heading, '');
      for (const bullet of section.bullets) lines.push('- ' + bullet);
      lines.push('');
    }
  }
  if (evidence.length > 0) {
    lines.push('## 引用来源', '');
    evidence.forEach((e, i) => lines.push('[' + (i + 1) + '] 《' + e.docTitle + '》' + (e.page ? ' 第' + e.page + '页' : '') + '：' + e.snippet));
    lines.push('');
  } else {
    lines.push('## 引用来源', '', '- 本次未使用知识库证据，内容需教师核对后使用', '');
  }
  return lines.join('\n');
}

export const docTools: ToolSpec[] = [
  {
    name: 'doc.write',
    description: '生成 Markdown 文稿产物（教案/任务单/公文/汇总说明等）',
    parameters: {
      docType: { type: 'string', description: 'lesson-plan | worksheet | doc | sheet | explain | guard', required: true },
      title: { type: 'string', description: '文稿标题' },
      content: { type: 'string', description: '正文（由模型撰写时传入）' },
    },
    producesArtifact: true,
    async handler(args, ctx) {
      const docType = str(args, 'docType', 'lesson-plan');
      const prompt = str(args, 'title') || str(args, 'query') || '未命名任务';
      const title = str(args, 'title') || defaultTitle(docType);
      const content = str(args, 'content');
      const evidence = evidenceOf(ctx).map((c) => ({ docTitle: c.docTitle, page: c.page, snippet: c.snippet }));
      const markdown = composeMarkdown({ title, docType, content: content || undefined, prompt, evidence });
      const fileName = slug(title) + '.md';
      const abs = join(ctx.workspace.artifacts, fileName);
      writeFileSync(abs, markdown, 'utf8');
      return {
        ok: true,
        digest: '已生成文稿 ' + fileName + '（' + markdown.length + ' 字符）',
        data: { path: abs, fileName, docType },
        artifact: {
          id: 'a-' + fileName,
          fileName,
          type: artifactType(docType),
          title,
          version: 1,
          status: 'ready',
        },
      };
    },
  },
];

export function defaultTitle(docType: string): string {
  const map: Record<string, string> = {
    'lesson-plan': '教学设计（初稿）',
    worksheet: '分层任务单',
    doc: '事项文稿（初稿）',
    sheet: '数据处理汇总说明',
    explain: '学习讲解稿',
    guard: '作业边界说明与自查清单',
  };
  return map[docType] ?? '文稿';
}

function artifactType(docType: string): ArtifactType {
  if (docType === 'worksheet') return 'worksheet';
  if (docType === 'sheet') return 'sheet';
  if (docType === 'doc') return 'doc';
  // 学生讲解稿不是教案：类型如实标注，避免产物中心把它当成备课产物
  if (docType === 'explain') return 'doc';
  // 护栏说明是给学生的边界说明，不是教学计划
  if (docType === 'guard') return 'doc';
  return 'lesson-plan';
}

function slug(title: string): string {
  const safe = title.split('').filter((ch) => /[\w\u4e00-\u9fa5-]/.test(ch)).join('');
  return (safe || 'artifact').slice(0, 40) + '-' + Date.now().toString(36);
}
