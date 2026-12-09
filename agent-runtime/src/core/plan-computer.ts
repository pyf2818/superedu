/** 电脑控制意图的步骤模板：独立成文件，避免 planner.ts 继续膨胀（单文件体积上限是硬约束） */
import type { RuntimePlanStep, StepHint, TaskInput } from './types.ts';

export interface PlanSeed { title: string; acceptance: string; kind: RuntimePlanStep['kind']; hint?: StepHint }

/** 驾驶舱目标：去掉指令前缀，只留用户描述的操作目标（避免把「请用 computer.plan」写进清单标题） */
export function goalOf(input: TaskInput): string {
  const matched = input.prompt.match(/目标：(.+)$/);
  return (matched?.[1] ?? input.prompt).trim().slice(0, 80);
}

/**
 * 演示优先的四步：
 *   1. 先读白名单（能力边界）
 *   2. 再观察（通道未接入就如实说不可用）
 *   3. 生成清单（只描述动作，不动桌面）
 *   4. 复核留痕（高风险必须人工确认）
 */
export function officeComputerSeeds(input: TaskInput): PlanSeed[] {
  return [
    { title: '读取能力边界与白名单', acceptance: '列出允许的软件与站点、以及永久禁止项', kind: 'search', hint: { tool: 'computer.whitelist', args: {} } },
    { title: '观察当前屏幕状态', acceptance: '通道未接入时如实报不可用，不编造窗口', kind: 'search', hint: { tool: 'computer.observe', args: {} } },
    { title: '生成演示清单（先演示后执行）', acceptance: '每步含风险级、预期影响与是否需确认', kind: 'draft', hint: { tool: 'computer.plan', args: { goal: goalOf(input) } } },
    { title: '执行前复核与留痕', acceptance: '高风险步骤须人工确认；未接入时不得声称已执行', kind: 'verify' },
  ];
}