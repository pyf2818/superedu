/**
 * 适配层：把本仓的能力接到 pi 内核上。
 *
 * 边界：内核（pi-loop.ts）只认 PiTool/PiStreamFn；本仓工具只认 ToolSpec/ToolResult。
 * 两边互不 import 对方实现，只在这一个文件里做转换，避免内核换代时把业务拖下水。
 *
 * 同时也解释了「浏览器自动化 / 电脑控制是 Agent 的能力」这件事：它们就是注册表里的 ToolSpec，
 * 经 asPiTools() 变成模型可调的动作，不存在第二套入口。
 */
import type { Capability, ModelMessage, ModelProvider } from '../models/provider.ts';
import type { ToolSpec } from '../tools/types.ts';
import type { ToolContext, ToolResult } from './types.ts';
import type { PiContext, PiLoopConfig, PiMessage, PiStreamFn, PiTool, PiToolResult } from './pi-types.ts';

export interface PiBridgeOptions {
  provider: ModelProvider;
  capability: Capability;
  /** 给模型的动作面：按名字挑；不传=全部（生产上应显式收窄） */
  toolNames?: string[];
  specs: ToolSpec[];
  /** 真实执行入口，通常是 ToolRegistry.run 绑好任务上下文 */
  run(name: string, args: Record<string, unknown>): Promise<ToolResult>;
  maxTurns?: number;
}

/** 工具说明压成一行：模型看到的就是这份，参数只给名字和必填标记，省 token */
export function toolBriefs(specs: ToolSpec[], toolNames?: string[]): Array<{ name: string; description: string; parameters: string }> {
  return pick(specs, toolNames).map((spec) => ({
    name: spec.name,
    description: spec.description,
    parameters: Object.entries(spec.parameters)
      .map(([key, param]) => key + (param.required ? '' : '?') + ':' + param.type)
      .join(', '),
  }));
}

function pick(specs: ToolSpec[], toolNames?: string[]): ToolSpec[] {
  if (!toolNames || toolNames.length === 0) return specs;
  const allow = new Set(toolNames);
  return specs.filter((spec) => allow.has(spec.name));
}

/** 工具结果 → 内核结果：失败也要回灌（模型要知道为什么失败），不允许静默吞掉 */
export function toPiResult(result: ToolResult): PiToolResult {
  if (result.ok) {
    const extra = result.citations?.length ? '（引用 ' + result.citations.length + ' 条）' : '';
    return { content: result.digest + extra };
  }
  return { content: '执行失败：' + (result.error ?? result.digest) };
}

export function asPiTools(specs: ToolSpec[], run: PiBridgeOptions['run'], toolNames?: string[]): PiTool[] {
  return pick(specs, toolNames).map((spec) => ({
    name: spec.name,
    description: spec.description,
    async execute(args: Record<string, unknown>): Promise<PiToolResult> {
      return toPiResult(await run(spec.name, args));
    },
  }));
}

/** 会话历史 → 模型消息：保留原生 toolCalls 与 toolCallId，保障主流模型的函数调用因果链 */
export function toModelMessages(messages: PiMessage[]): ModelMessage[] {
  return messages.map((message) => {
    if (message.role === 'toolResult') {
      return { role: 'tool', content: message.content, name: message.toolName, toolCallId: message.toolCallId };
    }
    if (message.role === 'assistant' && message.toolCalls?.length) {
      return {
        role: 'assistant',
        content: message.content ?? '',
        toolCalls: message.toolCalls.map((call) => ({ id: call.id, name: call.name, args: call.arguments })),
      };
    }
    return { role: message.role, content: message.content };
  });
}

/** 把 provider 的流接成内核的 streamFn：内核只关心「说了什么」和「要调什么」 */
export function asPiStreamFn(provider: ModelProvider, capability: Capability, specs: ToolSpec[], toolNames?: string[]): PiStreamFn {
  const tools = toolBriefs(specs, toolNames);
  return async function* stream(context: PiContext, signal?: AbortSignal) {
    const request = {
      capability,
      messages: [{ role: 'system' as const, content: context.systemPrompt }, ...toModelMessages(context.messages)],
      tools,
    };
    for await (const chunk of provider.stream(request)) {
      if (signal?.aborted) return;
      if (chunk.type === 'delta') {
        if (chunk.text) yield { type: 'delta' as const, text: chunk.text };
      } else if (chunk.type === 'tool_call') {
        yield {
          type: 'tool_call' as const,
          call: { id: chunk.call.id, name: chunk.call.name, arguments: chunk.call.args },
        };
      }
    }
  };
}

/** 一步到位拿到内核配置：接线时只要给 provider + 注册表 + 任务上下文 */
export function bridgePiLoop(options: PiBridgeOptions): Pick<PiLoopConfig, 'tools' | 'streamFn' | 'maxTurns'> {
  return {
    tools: asPiTools(options.specs, options.run, options.toolNames),
    streamFn: asPiStreamFn(options.provider, options.capability, options.specs, options.toolNames),
    maxTurns: options.maxTurns,
  };
}

/** 最小动作面：GUI 场景只给这几个，别把 40 个工具一次性倒给模型 */
export const GUI_TOOL_NAMES = ['browser.probe', 'browser.plan', 'browser.run', 'computer.observe', 'computer.plan', 'computer.step'];

/** 任务上下文 → 给模型的一句话边界声明（省得模型去调没给它的工具） */
export function scopeHint(context: ToolContext, allowed: string[]): string {
  return '当前任务 ' + context.taskId + '，可用动作：' + allowed.join('、') + '。不要调用未列出的工具。';
}