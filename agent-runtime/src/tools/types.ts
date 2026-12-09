/** 工具契约：所有能力（含未来的浏览器自动化、电脑控制）都必须实现这个接口 */
import type { ToolContext, ToolResult } from '../core/types.ts';

export interface ToolParam {
  type: 'string' | 'number' | 'boolean';
  description: string;
  required?: boolean;
}

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, ToolParam>;
  /** 产物型工具：结果会注册为可交付产物 */
  producesArtifact?: boolean;
  handler(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult>;
}

export function str(args: Record<string, unknown>, key: string, fallback = ''): string {
  const value = args[key];
  return typeof value === 'string' ? value : fallback;
}

export function num(args: Record<string, unknown>, key: string, fallback: number): number {
  const value = args[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function bool(args: Record<string, unknown>, key: string, fallback = false): boolean {
  const value = args[key];
  return typeof value === 'boolean' ? value : fallback;
}
