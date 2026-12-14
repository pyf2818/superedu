/** 演示优先：把目标翻译成「将要做什么」的步骤清单，每步标注风险与预期影响 */
import type { RiskLevel } from '../../../../packages/sdk/src/index.ts';
import { riskOf, type ComputerAction } from './guard.ts';

export interface PlanStep {
  id: string;
  title: string;
  action: ComputerAction;
  level: RiskLevel;
  reason: string;
  expected: string;
  needsApproval: boolean;
}

export interface DemoPlan {
  goal: string;
  mode: 'demo';
  steps: PlanStep[];
  approvals: number;
  channel: 'not_connected';
  note: string;
}

interface Recipe { match: RegExp; title: string; action: ComputerAction; expected: string }

/** 规则表只覆盖常见教学办公流程；命中不了就退化为通用流程，不猜测用户意图 */
const RECIPES: Recipe[] = [
  {
    match: /(报名|填报|提交|申报)/,
    title: '打开填报入口并逐项填写表单',
    action: { kind: 'app', target: 'browser', summary: '在白名单站点定位表单，按用户给定内容逐字段填入' },
    expected: '表单字段与用户给定内容一致，提交按钮尚未点击',
  },
  {
    match: /(汇总|统计|表格|名单|核对|成绩)/,
    title: '打开表格并读取指定列',
    action: { kind: 'app', target: 'spreadsheet', summary: '以只读方式打开用户指定的表格文件，读取列名与数据行' },
    expected: '读到完整表头与数据行，源文件保持只读',
  },
  {
    match: /(下载|附件|规程|通知|资料|赛项)/,
    title: '检索并下载官方附件',
    action: { kind: 'external', target: 'edu-gov', summary: '在白名单站点检索附件并下载到工作区 uploads' },
    expected: '附件落到工作区 uploads，文件名与站点一致',
  },
];

const DEFAULT_RECIPE: Recipe = {
  match: /./,
  title: '打开白名单应用并定位目标界面',
  action: { kind: 'app', target: 'browser', summary: '启动白名单应用，定位到用户描述的目标界面' },
  expected: '前台窗口停在目标界面，未做任何修改',
};

function step(index: number, title: string, action: ComputerAction, expected: string): PlanStep {
  const risk = riskOf(action);
  return { id: 's' + index, title, action, level: risk.level, reason: risk.reason, expected, needsApproval: risk.level === 'L3' };
}

export function buildPlan(goal: string, site: string): DemoPlan {
  const steps: PlanStep[] = [
    step(1, '观察当前屏幕与窗口', { kind: 'observe', target: 'screen', summary: '读取前台窗口标题与可见控件树' }, '确认起始状态，避免在错误窗口上操作'),
  ];
  const matched = RECIPES.filter((r) => r.match.test(goal));
  const chosen = matched.length ? matched : [DEFAULT_RECIPE];
  for (const recipe of chosen) {
    steps.push(step(steps.length + 1, recipe.title, recipe.action, recipe.expected));
  }
  steps.push(
    step(steps.length + 1, '执行前逐条复核动作清单', { kind: 'observe', target: 'screen', summary: '比对计划与实际界面，确认无多余动作' }, '人工确认通过后才允许进入执行'),
  );
  const note = '演示模式：仅生成动作清单，未对真实电脑做任何操作' + (site ? '（目标站点：' + site + '）' : '') + '；纯观察步骤现已可真实执行（读窗口、截屏留证），点击与键入仍需本地代理逐次授权。';
  return { goal, mode: 'demo', steps, approvals: steps.filter((s) => s.needsApproval).length, channel: 'not_connected', note };
}

export function planDigest(plan: DemoPlan): string {
  const risky = plan.steps.filter((s) => s.needsApproval).length;
  return '已生成 ' + plan.steps.length + ' 步演示清单' + (risky ? '（其中 ' + risky + ' 步需人工确认）' : '') + '，尚未执行任何真实操作';
}
