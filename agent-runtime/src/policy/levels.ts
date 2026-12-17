/** 动作分级：把「能干什么」与「需不需要人点确认」解耦，工具只需声明自己是哪一级 */
import type { RiskLevel } from '../../../packages/sdk/src/index.ts';

export interface RiskProfile {
  tool: string;
  level: RiskLevel;
  reason: string;
}

const TABLE: Record<string, RiskProfile> = {
  'kb.search': { tool: 'kb.search', level: 'L0', reason: '只读检索' },
  'fs.read': { tool: 'fs.read', level: 'L0', reason: '只读工作区文件' },
  'fs.list': { tool: 'fs.list', level: 'L0', reason: '只读列目录' },
  'web.fetch': { tool: 'web.fetch', level: 'L0', reason: '只读外部公开页面' },
  'doc.write': { tool: 'doc.write', level: 'L1', reason: '工作区内生成文稿产物' },
  'page.build': { tool: 'page.build', level: 'L1', reason: '工作区内生成网页产物' },
  'explain.build': { tool: 'explain.build', level: 'L1', reason: '工作区内生成讲解动画产物' },
  'sheet.read': { tool: 'sheet.read', level: 'L0', reason: '只读表格数据' },
  'sheet.verify': { tool: 'sheet.verify', level: 'L1', reason: '回读产物做数值核对' },
  'sheet.transform': { tool: 'sheet.transform', level: 'L2', reason: '批量改写表格数据（源表只读、结果另存）' },
  'outbound.prepare': { tool: 'outbound.prepare', level: 'L1', reason: '只生成待执行清单，不外发' },
  'outbound.submit': { tool: 'outbound.submit', level: 'L3', reason: '对外提交数据（不可逆，必须人工确认）' },
  'comp.sources': { tool: 'comp.sources', level: 'L0', reason: '只读信息源清单' },
  'comp.collect': { tool: 'comp.collect', level: 'L2', reason: '抓取外部页面并可能落盘附件' },
  'comp.timeline': { tool: 'comp.timeline', level: 'L1', reason: '工作区内生成时间线产物' },
  'computer.whitelist': { tool: 'computer.whitelist', level: 'L0', reason: '只读白名单与禁止项' },
  'computer.observe': { tool: 'computer.observe', level: 'L0', reason: '只读屏幕与窗口观察' },
  'computer.steps': { tool: 'computer.steps', level: 'L0', reason: '只读回看演示清单' },
  'computer.plan': { tool: 'computer.plan', level: 'L1', reason: '仅生成演示清单并落盘，不动真实桌面' },
  'computer.screen': { tool: 'computer.screen', level: 'L0', reason: '只读截取本机屏幕留证，不改动任何应用状态' },
  'computer.execute': { tool: 'computer.execute', level: 'L3', reason: '操控真实桌面（不可逆，必须人工确认）' },
  'fs.write': { tool: 'fs.write', level: 'L2', reason: '写入工作区（非产物目录）' },
  'fs.edit': { tool: 'fs.edit', level: 'L2', reason: '就地修改工作区已有文件' },
  'net.post': { tool: 'net.post', level: 'L3', reason: '对外发送数据' },
  'browser.policy': { tool: 'browser.policy', level: 'L0', reason: '只读探测通道与站点边界' },
  'browser.fill': { tool: 'browser.fill', level: 'L2', reason: '在真实浏览器填报字段（尚未提交，可人工复核）' },
  'browser.submit': { tool: 'browser.submit', level: 'L3', reason: '浏览器提交表单（不可逆）' },
  'shell.exec': { tool: 'shell.exec', level: 'L3', reason: '执行本机命令' },
  'office.export': { tool: 'office.export', level: 'L1', reason: '工作区内生成 Word/PDF/PPT/Excel 产物' },
  'office.read': { tool: 'office.read', level: 'L0', reason: '只读解析文档正文' },
  'office.inspect': { tool: 'office.inspect', level: 'L0', reason: '只读抽取文档结构（段落/表格/页数）' },
  'fs.locate': { tool: 'fs.locate', level: 'L0', reason: '只读定位文件与内容命中位置' },
  'memory.save': { tool: 'memory.save', level: 'L1', reason: '写入用户级记忆库（自动脱敏）' },
  'memory.search': { tool: 'memory.search', level: 'L0', reason: '只读检索记忆' },
  'memory.forget': { tool: 'memory.forget', level: 'L1', reason: '删除用户记忆条目' },
  'skill.list': { tool: 'skill.list', level: 'L0', reason: '只读列出工作区技能' },
  'skill.save': { tool: 'skill.save', level: 'L1', reason: '工作区内保存技能（SKILL.md）' },
  'workflow.list': { tool: 'workflow.list', level: 'L0', reason: '只读列出工作区工作流' },
  'workflow.get': { tool: 'workflow.get', level: 'L0', reason: '只读读取工作流步骤' },
  'workflow.save': { tool: 'workflow.save', level: 'L1', reason: '工作区内保存工作流' },
  'visual.build': { tool: 'visual.build', level: 'L1', reason: '工作区内生成 3D 互动课件产物' },
  'image.generate': { tool: 'image.generate', level: 'L2', reason: '调用外部生图接口并落盘图片（有外部网络与计费影响）' },
  // Claude Code 对齐工具（SUPEREDU_CC_TOOLS=1 时启用）的分级
  'Read': { tool: 'Read', level: 'L0', reason: '只读本地文件' },
  'Glob': { tool: 'Glob', level: 'L0', reason: '只读文件名检索' },
  'Grep': { tool: 'Grep', level: 'L0', reason: '只读内容检索' },
  'WebFetch': { tool: 'WebFetch', level: 'L0', reason: '只读抓取网页正文' },
  'WebSearch': { tool: 'WebSearch', level: 'L0', reason: '只读联网检索' },
  'ToolSearch': { tool: 'ToolSearch', level: 'L0', reason: '只读检索可用工具' },
  'TaskList': { tool: 'TaskList', level: 'L0', reason: '只读任务列表' },
  'TaskGet': { tool: 'TaskGet', level: 'L0', reason: '只读任务详情' },
  'TaskOutput': { tool: 'TaskOutput', level: 'L0', reason: '只读后台任务输出' },
  'TodoWrite': { tool: 'TodoWrite', level: 'L1', reason: '更新会话清单（可逆）' },
  'TaskCreate': { tool: 'TaskCreate', level: 'L1', reason: '新建任务条目' },
  'TaskUpdate': { tool: 'TaskUpdate', level: 'L1', reason: '更新任务字段' },
  'EnterPlanMode': { tool: 'EnterPlanMode', level: 'L1', reason: '切换计划模式' },
  'ExitPlanMode': { tool: 'ExitPlanMode', level: 'L1', reason: '提交计划待确认' },
  'Config': { tool: 'Config', level: 'L1', reason: '读写运行时配置' },
  'Skill': { tool: 'Skill', level: 'L1', reason: '调用已装载技能' },
  'SendUserMessage': { tool: 'SendUserMessage', level: 'L1', reason: '向用户输出消息' },
  'StructuredOutput': { tool: 'StructuredOutput', level: 'L1', reason: '返回结构化结果' },
  'Sleep': { tool: 'Sleep', level: 'L1', reason: '等待后再轮询' },
  'TeamCreate': { tool: 'TeamCreate', level: 'L1', reason: '创建协作团队' },
  'SendMessage': { tool: 'SendMessage', level: 'L1', reason: '团队内部通信' },
  'Write': { tool: 'Write', level: 'L2', reason: '写入/覆盖文件（工作区内）' },
  'Edit': { tool: 'Edit', level: 'L2', reason: '就地修改文件（工作区内）' },
  'NotebookEdit': { tool: 'NotebookEdit', level: 'L2', reason: '修改 notebook cell' },
  'EnterWorktree': { tool: 'EnterWorktree', level: 'L2', reason: '创建隔离工作树' },
  'ExitWorktree': { tool: 'ExitWorktree', level: 'L2', reason: '退出并可能删除工作树' },
  'CronCreate': { tool: 'CronCreate', level: 'L2', reason: '注册定时任务' },
  'CronDelete': { tool: 'CronDelete', level: 'L2', reason: '删除定时任务' },
  'CronList': { tool: 'CronList', level: 'L0', reason: '只读定时任务列表' },
  'TeamDelete': { tool: 'TeamDelete', level: 'L2', reason: '解散团队' },
  'Bash': { tool: 'Bash', level: 'L3', reason: '执行本机命令（不可逆）' },
  'PowerShell': { tool: 'PowerShell', level: 'L3', reason: '执行本机 PowerShell（不可逆）' },
  'REPL': { tool: 'REPL', level: 'L3', reason: '执行脚本并可串联工具' },
  'Agent': { tool: 'Agent', level: 'L3', reason: '委派子智能体执行真实任务' },
  'TaskStop': { tool: 'TaskStop', level: 'L2', reason: '终止后台任务' },
  'AskUserQuestion': { tool: 'AskUserQuestion', level: 'L1', reason: '向用户提问以消除歧义' },
  'RemoteTrigger': { tool: 'RemoteTrigger', level: 'L3', reason: '调用远端触发器（存在外部副作用）' },
  'LSP': { tool: 'LSP', level: 'L0', reason: '只读语言服务查询' },
  'ListMcpResourcesTool': { tool: 'ListMcpResourcesTool', level: 'L0', reason: '只读 MCP 资源清单' },
  'ReadMcpResourceTool': { tool: 'ReadMcpResourceTool', level: 'L0', reason: '只读 MCP 资源内容' },
};

const FATAL_PATTERNS: RegExp[] = [
  /rm\s+-rf\s+\//i,
  /del\s+\/f\s+\/s\s+\/q\s+[a-z]:\\/i,
  /format\s+[a-z]:/i,
  /shutdown\s+\/s/i,
  /diskpart/i,
  /reg\s+delete\s+HKLM/i,
];

export function classify(tool: string, args: Record<string, unknown>): RiskProfile {
  const body = JSON.stringify(args);
  if (FATAL_PATTERNS.some((p) => p.test(body))) {
    return { tool, level: 'L4', reason: '命中破坏性命令黑名单，永久禁止' };
  }
  return TABLE[tool] ?? { tool, level: 'L3', reason: '未登记工具，按最高风险处理' };
}

export function needsHuman(level: RiskLevel): boolean {
  return level === 'L3';
}

/**
 * 按执行模式决定这个级别要不要人工确认：
 * auto  只问 L3 危险操作；
 * semi  同 auto（计划确认另走 planApprovalRequired，不在此处）；
 * manual 每个非只读动作都问（L1/L2/L3）。
 * L0 只读与 L4 永久禁止都不需要确认。任何模式都不能把 L3 放成免确认。
 */
export function shouldAsk(level: RiskLevel, execMode: 'auto' | 'semi' | 'manual' = 'semi'): boolean {
  if (level === 'L0') return false;
  if (level === 'L4') return false;
  if (execMode === 'manual') return true;
  return needsHuman(level);
}
