/**
 * 专家团：内置成员（与 agent-runtime SUBAGENTS 同名同职责的只读镜像）+ 用户自定义（服务端按账号存）。
 * 单独成文件：档案抽屉的「专家团」页与分派说明都用这份数据。
 */
import { ref } from 'vue';
import { experts, type ExpertView } from '@superedu/sdk';

/** 内置成员只读镜像：界面展示用，运行时分派以 agent-runtime SUBAGENTS 为准 */
export interface BuiltinExpert {
  id: string;
  name: string;
  role: string;
  capability: string;
  tools: string[];
  platform: string;
}

export const BUILTIN_EXPERTS: BuiltinExpert[] = [
  { id: 'researcher', name: '检索员', role: '只找证据：检索知识库、读表格、采官方页面、看白名单与屏幕，不改稿', capability: 'fast.chat', tools: ['kb.search', 'sheet.read', 'comp.sources', 'comp.collect', 'web.fetch', 'fs.list', 'office.read'], platform: 'general' },
  { id: 'analyst', name: '研判员', role: '拆目标与风险：只读资料，产出分析与口径', capability: 'reasoning.long', tools: ['kb.search', 'fs.read', 'fs.list', 'sheet.read', 'comp.timeline'], platform: 'general' },
  { id: 'writer', name: '撰写员', role: '按大纲成稿或出清单：写教案、公文、说明与操作演示清单', capability: 'doc.office', tools: ['doc.write', 'sheet.transform', 'comp.timeline', 'outbound.prepare'], platform: 'general' },
  { id: 'maker', name: '排版员', role: '把稿子变成可交付件：网页、3D/动画演示、导出件、待提交清单', capability: 'code.generation', tools: ['page.build', 'explain.build', 'visual.build', 'office.export'], platform: 'general' },
  { id: 'checker', name: '校验员', role: '按验收标准验产物：不一致就打回，不替作者改', capability: 'fast.chat', tools: ['sheet.verify', 'fs.read', 'office.read'], platform: 'general' },
  { id: 'courseware', name: '课件师', role: '把讲稿变成 BOPPPS 分页课件与随堂互动', capability: 'code.generation', tools: ['page.build', 'explain.build', 'visual.build'], platform: 'teaching' },
  { id: 'curriculum', name: '教研员', role: '对照课标与学情拆教学目标、定重难点', capability: 'reasoning.long', tools: ['kb.search', 'fs.read', 'sheet.read'], platform: 'teaching' },
  { id: 'secretary', name: '文秘员', role: '纪要、通知、函件成稿与格式校对', capability: 'doc.office', tools: ['doc.write', 'office.export'], platform: 'office' },
  { id: 'tabulator', name: '制表员', role: '把杂乱数据清洗成表格、做核对与汇总', capability: 'doc.office', tools: ['sheet.read', 'sheet.transform', 'sheet.verify'], platform: 'office' },
  { id: 'scout', name: '情报员', role: '采官方渠道、抽报名与赛程节点，每条带来源', capability: 'fast.chat', tools: ['comp.sources', 'comp.collect', 'web.fetch'], platform: 'competition' },
  { id: 'coach', name: '备赛教练', role: '按规程拆参赛策略与分工，产出推进时间轴', capability: 'reasoning.long', tools: ['comp.timeline', 'kb.search', 'sheet.read'], platform: 'competition' },
  { id: 'tutor', name: '伴学导师', role: '把概念拆成可视化讲解与分步演示', capability: 'reasoning.long', tools: ['kb.search', 'explain.build', 'page.build'], platform: 'study' },
];

/** 自定义专家（服务端按账号存） */
export const customExperts = ref<ExpertView[]>([]);
export const expertsError = ref('');

export async function loadExperts(): Promise<void> {
  try {
    customExperts.value = (await experts.list()).experts;
    expertsError.value = '';
  } catch (err) {
    expertsError.value = err instanceof Error ? err.message : String(err);
  }
}

/** 整表保存；成功后本地同步服务端返回的清洗版 */
export async function saveExpertList(list: ExpertView[]): Promise<boolean> {
  try {
    customExperts.value = (await experts.save(list)).experts;
    expertsError.value = '';
    return true;
  } catch (err) {
    expertsError.value = err instanceof Error ? err.message : String(err);
    return false;
  }
}

export const EXPERT_PLATFORM_NAMES: Record<string, string> = {
  general: '通用',
  teaching: '教学',
  office: '办公',
  competition: '竞赛',
  study: '助学',
};

export const EXPERT_CAPABILITY_NAMES: Record<string, string> = {
  'fast.chat': '快答',
  'reasoning.long': '深度研判',
  'doc.office': '成文',
  'code.generation': '代码/排版',
};
