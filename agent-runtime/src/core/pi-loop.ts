/**
 * pi 内核移植层：Agent 循环。
 * 逐段对齐上游 `earendil-works/pi` 的 `packages/agent/src/agent-loop.ts`（快照 commit b7a6be8，2026-12-09）。
 *
 * 保真的四条硬语义：
 *  1. 双层循环：内层「工具调用 + 插话」，外层「agent 想停但还有 follow-up」；
 *  2. 一轮多个工具调用**并行执行、结果按声明顺序**回灌，逐个发 tool_execution_start/end；
 *  3. 早期收束：本批每个结果 `terminate === true` 才收束（被 block 的结果也可带 terminate 参与）；
 *  4. 钩子语义：beforeToolCall 返回 block/reason/terminate；afterToolCall 是**逐字段覆盖**，不是整体替换。
 *
 * 与上游的差异只保留一处（安全护栏）：`maxTurns` 硬预算，上游由外层调用方控制，内核不设限。
 */
import type {
  PiAfterToolCallResult,
  PiBeforeToolCallResult,
  PiContext,
  PiEventSink,
  PiLoopConfig,
  PiMessage,
  PiNextTurnSnapshot,
  PiTool,
  PiToolCall,
  PiToolResult,
} from './pi-types.ts';

const DEFAULT_MAX_TURNS = 40;
const BLOCKED_DEFAULT = '该工具调用被策略拦截，未执行';

/** 入口：带新消息启动（对应上游 agentLoop） */
export async function runPiLoop(
  prompts: PiMessage[],
  context: PiContext,
  config: PiLoopConfig,
  emit: PiEventSink,
  signal?: AbortSignal,
): Promise<PiMessage[]> {
  const committed: PiMessage[] = [...prompts];
  const current: PiContext = { ...context, messages: [...context.messages, ...prompts] };

  await emit({ type: 'agent_start' });
  await emit({ type: 'turn_start' });
  for (const message of prompts) await pushMessage(message, committed, emit);

  await runLoop(current, committed, config, emit, signal);
  return committed;
}

async function runLoop(
  initialContext: PiContext,
  newMessages: PiMessage[],
  config: PiLoopConfig,
  emit: PiEventSink,
  signal?: AbortSignal,
): Promise<void> {
  let context = initialContext;
  let lastTurn: PiNextTurnSnapshot | undefined;
  let pending: PiMessage[] = await collect(config.getSteeringMessages);
  let turns = 0;
  const limit = config.maxTurns ?? DEFAULT_MAX_TURNS;

  for (;;) {
    let hasMoreToolCalls = true;

    while (hasMoreToolCalls || pending.length > 0) {
      if (turns >= limit) {
        const stop: PiMessage = { role: 'assistant', content: '已达轮数上限（' + limit + '），停止并如实报告进展', timestamp: Date.now() };
        await pushMessage(stop, newMessages, emit);
        await emit({ type: 'agent_end', messages: newMessages });
        return;
      }
      turns += 1;

      const turn = await prepareTurn(lastTurn, config, context, pending);
      context = turn.context;
      pending = turn.pending;
      if (turn.started) await emit({ type: 'turn_start' });
      for (const message of [...turn.prepared, ...pending]) {
        await pushMessage(message, newMessages, emit);
        context = { ...context, messages: [...context.messages, message] };
      }
      pending = [];

      const assistant = await streamAssistant(context, config, emit, signal);
      await pushMessage(assistant, newMessages, emit);
      context = { ...context, messages: [...context.messages, assistant] };

      const calls = assistant.toolCalls ?? [];
      const batch = calls.length > 0 ? await executeToolCalls(calls, assistant, context, config, emit, signal) : undefined;
      if (batch) {
        for (const message of batch.messages) {
          await pushMessage(message, newMessages, emit);
          context = { ...context, messages: [...context.messages, message] };
        }
        await emit({ type: 'turn_end', message: assistant, toolResults: batch.messages });
        hasMoreToolCalls = !batch.terminate;
      } else {
        await emit({ type: 'turn_end', message: assistant, toolResults: [] });
        hasMoreToolCalls = false;
      }

      lastTurn = { context, messages: [] };
      pending = await collect(config.getSteeringMessages);
    }

    const followUp = await collect(config.getFollowUpMessages);
    if (followUp.length > 0) {
      pending = followUp;
      continue;
    }
    break;
  }

  await emit({ type: 'agent_end', messages: newMessages });
}

async function pushMessage(message: PiMessage, sink: PiMessage[], emit: PiEventSink): Promise<void> {
  await emit({ type: 'message_start', message });
  await emit({ type: 'message_end', message });
  sink.push(message);
}

async function collect(source?: () => Promise<PiMessage[]> | PiMessage[]): Promise<PiMessage[]> {
  if (!source) return [];
  return (await source()) ?? [];
}

interface TurnPrep {
  context: PiContext;
  prepared: PiMessage[];
  pending: PiMessage[];
  started: boolean;
}

/**
 * 轮间准备（对应上游 prepareNextTurn）：压缩后换上下文或切模型；
 * 准备期间可能又来了插话，只有此前没取到插话时才再取一次，避免一次吞掉两条（上游同样只poll一次）。
 */
async function prepareTurn(
  lastTurn: PiNextTurnSnapshot | undefined,
  config: PiLoopConfig,
  context: PiContext,
  pending: PiMessage[],
): Promise<TurnPrep> {
  if (!lastTurn) return { context, prepared: [], pending, started: false };
  const snapshot = await config.prepareNextTurn?.(lastTurn);
  const nextPending = pending.length === 0 ? await collect(config.getSteeringMessages) : pending;
  return { context: snapshot?.context ?? context, prepared: snapshot?.messages ?? [], pending: nextPending, started: true };
}

/** 一次模型调用：流式产出文本与工具调用（文本以 message_update 逐段广播，对应上游流式事件） */
async function streamAssistant(
  context: PiContext,
  config: PiLoopConfig,
  emit: PiEventSink,
  signal?: AbortSignal,
): Promise<PiMessage> {
  const messages = config.transformContext ? await config.transformContext(context.messages, signal) : context.messages;
  const view: PiContext = { ...context, messages };
  const draft: PiMessage = { role: 'assistant', content: '', timestamp: Date.now() };
  const calls: PiToolCall[] = [];

  for await (const event of config.streamFn(view, signal)) {
    if (signal?.aborted) break;
    if (event.type === 'delta') {
      draft.content += event.text;
      await emit({ type: 'message_update', message: draft, delta: event.text });
    } else {
      calls.push(event.call);
    }
  }

  return { ...draft, toolCalls: calls };
}

interface CallOutcome {
  call: PiToolCall;
  result: PiToolResult;
  isError: boolean;
  durationMs?: number;
}

interface BatchResult {
  messages: PiMessage[];
  terminate: boolean;
}

/**
 * 并行执行一批工具调用（对应上游 executeToolCallsParallel）：
 * 先逐个「参数修正 → beforeToolCall」，被拦的立即出结果；其余并发执行 → afterToolCall 覆盖 → 按序产出。
 */
async function executeToolCalls(
  calls: PiToolCall[],
  assistant: PiMessage,
  context: PiContext,
  config: PiLoopConfig,
  emit: PiEventSink,
  signal?: AbortSignal,
): Promise<BatchResult> {
  const tasks: Array<Promise<CallOutcome>> = [];

  for (const rawCall of calls) {
    await emit({ type: 'tool_execution_start', toolCallId: rawCall.id, toolName: rawCall.name, args: rawCall.arguments });

    const tool = config.tools.find((item) => item.name === rawCall.name);
    const call: PiToolCall = tool?.prepareArguments
      ? { ...rawCall, arguments: tool.prepareArguments(rawCall.arguments) }
      : rawCall;

    if (!tool) {
      tasks.push(Promise.resolve({ call, result: { content: '未知工具：' + rawCall.name }, isError: true }));
      continue;
    }

    const gate = await config.beforeToolCall?.({ assistantMessage: assistant, toolCall: call, context }, signal);
    if (gate?.block) {
      const blocked = blockedOutcome(call, gate);
      tasks.push(Promise.resolve(blocked));
      continue;
    }

    tasks.push(executeOne(tool, call, assistant, context, config, signal));
  }

  const ordered = await Promise.all(tasks);
  const messages: PiMessage[] = [];
  for (const item of ordered) {
    await emit({
      type: 'tool_execution_end',
      toolCallId: item.call.id,
      toolName: item.call.name,
      result: item.result.content.slice(0, 500),
      isError: item.isError,
      durationMs: item.durationMs,
    });
    messages.push({
      role: 'toolResult',
      content: item.result.content,
      toolCallId: item.call.id,
      toolName: item.call.name,
      isError: item.isError,
      timestamp: Date.now(),
    });
  }

  const terminate = ordered.length > 0 && ordered.every((item) => item.result.terminate === true);
  return { messages, terminate };
}

function blockedOutcome(call: PiToolCall, gate: PiBeforeToolCallResult): CallOutcome {
  return {
    call,
    result: { content: gate.reason ?? BLOCKED_DEFAULT, terminate: gate.terminate === true },
    isError: true,
  };
}

async function executeOne(
  tool: PiTool,
  call: PiToolCall,
  assistant: PiMessage,
  context: PiContext,
  config: PiLoopConfig,
  signal?: AbortSignal,
): Promise<CallOutcome> {
  if (signal?.aborted) return { call, result: { content: '操作已取消' }, isError: true };
  const started = Date.now();
  try {
    const raw = await tool.execute(call.arguments, signal);
    const override = await config.afterToolCall?.({ assistantMessage: assistant, toolCall: call, result: raw, isError: false, context }, signal);
    return { call, result: mergeResult(raw, override), isError: override?.isError === true, durationMs: Date.now() - started };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const failure: PiToolResult = { content: '工具执行失败：' + message };
    const override = await config.afterToolCall?.({ assistantMessage: assistant, toolCall: call, result: failure, isError: true, context }, signal);
    return { call, result: mergeResult(failure, override), isError: true, durationMs: Date.now() - started };
  }
}

/** 逐字段覆盖（对应上游 AfterToolCallResult 的合并语义，不做深合并） */
function mergeResult(base: PiToolResult, override?: PiAfterToolCallResult): PiToolResult {
  if (!override) return base;
  return {
    content: override.content ?? base.content,
    terminate: override.terminate ?? base.terminate,
  };
}