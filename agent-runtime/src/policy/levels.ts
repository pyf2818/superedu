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
  'computer.execute': { tool: 'computer.execute', level: 'L3', reason: '操控真实桌面（不可逆，必须人工确认）' },
  'fs.write': { tool: 'fs.write', level: 'L2', reason: '写入工作区（非产物目录）' },
  'net.post': { tool: 'net.post', level: 'L3', reason: '对外发送数据' },
  'browser.policy': { tool: 'browser.policy', level: 'L0', reason: '只读探测通道与站点边界' },
  'browser.fill': { tool: 'browser.fill', level: 'L2', reason: '在真实浏览器填报字段（尚未提交，可人工复核）' },
  'browser.submit': { tool: 'browser.submit', level: 'L3', reason: '浏览器提交表单（不可逆）' },
  'shell.exec': { tool: 'shell.exec', level: 'L3', reason: '执行本机命令' },
  'office.export': { tool: 'office.export', level: 'L1', reason: '工作区内生成 Word/PDF/PPT/Excel 产物' },
  'office.read': { tool: 'office.read', level: 'L0', reason: '只读解析文档正文' },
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
