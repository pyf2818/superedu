/**
 * Transcript 投影：把 SSE 事件流折叠成「人能顺着读」的对话行。
 * 参考成熟 Agent 产品的做法——用户消息一条对比色行、工具调用一行原地更新、
 * 结果用 ⎿ 挂在下面、产物与证据内联，而不是各占一块面板。
 * 这里只做纯函数，渲染在 AgentThread.vue，便于单测（tools/transcript-test.mjs）。
 */
import type { AgentEvent, AgentQuestion, ArtifactRef, Citation, PlanStep, TaskStatus } from '@superedu/sdk';
import { projectTeam, type TeamRow } from './team-transcript.ts';
export { projectTeam } from './team-transcript.ts';
export type { TeamMemberState, TeamRow } from './team-transcript.ts';

export interface UserRow { kind: 'user'; key: string; text: string; at?: number }
export interface AssistantRow { kind: 'assistant'; key: string; text: string; streaming: boolean; tokens: number }
export interface ToolRow {
  kind: 'tool'; key: string; name: string; arg: string; risk: string;
  status: 'running' | 'ok' | 'error'; digest: string; latencyMs?: number;
  /** 第几轮：内核每步先发一条 thinking.hint，同一步内的工具调用归一轮，界面标「第 N 轮」 */
  round: number;
  /** 本轮最多几路同时在跑（并发检测：start 时仍有未结束的工具才算并行） */
  roundParallel: number;
}
export interface PlanRow {
  kind: 'plan'; key: string; total: number; done: number; active: string; steps: PlanStep[];
}
export interface ArtifactRow { kind: 'artifact'; key: string; artifact: ArtifactRef }
export interface CitationRow { kind: 'citation'; key: string; sources: Citation[] }
export interface NoticeRow { kind: 'notice'; key: string; text: string }
/** 选择题：模型在 AskUserQuestion 上挂起时，把问题摊在流里等人作答 */
export interface QuestionRow { kind: 'question'; key: string; taskId: string; questions: AgentQuestion[] }
export interface ErrorRow { kind: 'error'; key: string; text: string }
/** 原始输出：离线模型会把「准备调用工具…」这类日志也写进 token，默认折叠，别让它淹掉对话 */
export interface RawRow { kind: 'raw'; key: string; text: string }

export type TranscriptRow =
  | UserRow | AssistantRow | ToolRow | PlanRow | TeamRow | ArtifactRow | CitationRow | NoticeRow | QuestionRow | ErrorRow | RawRow;

/** 多轮对话的一轮：提问、这一轮的回答正文、这一轮发生的事件 */
export interface TranscriptTurn {
  prompt: string;
  output: string;
  events: AgentEvent[];
  summary?: string;
}

export interface TranscriptInput {
  prompt: string;
  output: string;
  summary?: string;
  events: AgentEvent[];
  plan: PlanStep[];
  artifacts: ArtifactRef[];
  citations: Citation[];
  status: TaskStatus;
  error?: string;
  busy: boolean;
  /** 当前正在做什么（thinking.hint 的最新阶段），用于底部状态行 */
  stage?: string;
  /**
   * 多轮对话：有值时按轮次顺序渲染，每轮只显示自己那部分事件与正文。
   * 同一个任务里连续追问时用它——否则第一轮的工具调用会混进第二轮的正文里。
   */
  turns?: TranscriptTurn[];
}

/** 工具名 + 参数：列表里一行就能看出「它动了什么」 */
function toolArg(argsPreview: string): string {
  const raw = (argsPreview || '').trim();
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const first = Object.entries(parsed)[0];
    if (!first) return raw.slice(0, 60);
    const value = typeof first[1] === 'string' ? (first[1] as string) : JSON.stringify(first[1]);
    return first[0] + '=' + value.slice(0, 48);
  } catch {
    return raw.slice(0, 60);
  }
}

/** 证据按「文档」去重：同一篇文档命中多个片段只列一次，点开看全文，别把同一标题刷十遍 */
export function dedupeCitations(list: Citation[]): Citation[] {
  const out: Citation[] = [];
  for (const src of list) {
    if (!out.some((c) => c.docId === src.docId && c.docTitle === src.docTitle)) out.push(src);
  }
  return out;
}
const addCite = (list: Citation[], src: Citation): void => {
  if (!list.some((c) => c.docId === src.docId && c.docTitle === src.docTitle)) list.push(src);
};

/** 已结束轮次的投影缓存：宿主对已结束轮次复用同一 TranscriptTurn 对象时，流式输出不必每 token 重投影历史 */
const closedTurnRows = new WeakMap<TranscriptTurn, { status: TaskStatus; rows: TranscriptRow[] }>();

export function projectTranscript(input: TranscriptInput): TranscriptRow[] {
  const rows: TranscriptRow[] = [];

  // 多轮对话：每轮单独投影后按顺序拼起来。
  // 计划是整个任务一份（内核把追问也规划成了计划里的新步骤），所以只渲染一次；
  // 任务结束（completed/failed/needs_revision…）后计划行不再常驻流里——产物和结论才是用户要看的。
  const turnList = input.turns;
  if (turnList?.length) {
    if (input.plan.length && input.busy) {
      const done = input.plan.filter((s) => s.status === 'done').length;
      const active = input.plan.find((s) => s.status === 'doing')?.title ?? '';
      rows.push({ kind: 'plan', key: 'plan', total: input.plan.length, done, active, steps: input.plan });
    }
    const cited: Citation[] = [];
    turnList.forEach((turn, index) => {
      const last = index === turnList.length - 1;
      const cached = last ? undefined : closedTurnRows.get(turn);
      if (cached && cached.status === input.status) {
        for (const row of cached.rows) {
          if (row.kind === 'citation') { for (const src of row.sources) addCite(cited, src); continue; }
          rows.push(row);
        }
        return;
      }
      const turnRows = projectTranscript({
        prompt: turn.prompt,
        output: turn.output,
        summary: turn.summary,
        events: turn.events,
        plan: [],
        artifacts: [],
        citations: [],
        status: input.status,
        error: '',
        // 只有最后一轮可能在流式输出：光标不能挂在已经结束的那一轮上
        busy: last ? input.busy : false,
        stage: '',
      });
      // 每轮的行 key 都要加轮次前缀：不同轮的 key 会重复（都是 u-0 / as / t-0），撞 key 会让 Vue 错渲
      const prefixed = turnRows.map((row) => ({ ...row, key: 'r' + index + '-' + row.key }));
      if (!last) closedTurnRows.set(turn, { status: input.status, rows: prefixed });
      for (const row of prefixed) {
        // 多轮的证据合并成末尾一条「引用 N 条证据」，不在每轮下面各挂一份
        if (row.kind === 'citation') { for (const src of row.sources) addCite(cited, src); continue; }
        rows.push(row);
      }
    });
    if (cited.length) rows.push({ kind: 'citation', key: 'cites', sources: cited });
    if (input.error?.trim()) rows.push({ kind: 'error', key: 'err', text: input.error.trim() });
    return rows;
  }

  // 同名工具可能并发执行：按名字做键会让后一个 start 覆盖前一个，end 也只会命中后者。
  // 这里改成每个名字挂一个队列，end 按先来先配对的顺序取走最早的未完成行；
  // 行本身的 Vue 键还是事件序号（'t-'+index），同名并发也不会撞 key。
  const open = new Map<string, ToolRow[]>();
  /** 轮次：内核每步先发 thinking.hint（步骤标题），同一批工具算一轮，界面上标「第 N 轮」 */
  let round = 0;

  if (input.prompt.trim()) rows.push({ kind: 'user', key: 'u-0', text: input.prompt.trim() });

  // 计划行只在任务运行中显示：结束后流里留正文、产物与结论，进度条不再常驻顶部
  if (input.plan.length && input.busy) {
    const done = input.plan.filter((s) => s.status === 'done').length;
    const active = input.plan.find((s) => s.status === 'doing')?.title ?? '';
    rows.push({ kind: 'plan', key: 'plan', total: input.plan.length, done, active, steps: input.plan });
  }

  // 团队：分派之后紧跟一行「谁负责什么」，读起来才知道这一步是谁干的
  const team = projectTeam(input.events);
  if (team.length) rows.push({ kind: 'team', key: 'team', members: team });

  /** 并发检测：start 时仍有未结束的工具 = 并行；内核每步先发 thinking.hint，据此切「第 N 轮」 */
  let inflight = 0;
  let roundPeak = 1;
  const peakOf = new Map<number, number>();
  const stamp = (row: ToolRow): ToolRow => {
    const best = Math.max(roundPeak, peakOf.get(row.round) ?? 0);
    for (const other of rows) if (other.kind === 'tool' && other.round === row.round) other.roundParallel = best;
    return row;
  };

  /** 证据先攒着：正文结束后合并成一条挂在最后，不在执行流里反复占版面 */
  const pendingCites: Citation[] = [];

  input.events.forEach((event, index) => {
    if (event.type === 'thinking.hint') {
      // 上一步的峰值记进各轮：新一轮开始，计数复位
      if (round > 0) peakOf.set(round, Math.max(peakOf.get(round) ?? 1, roundPeak));
      round += 1;
      inflight = 0;
      roundPeak = 1;
      return;
    }
    if (event.type === 'tool.start') {
      inflight += 1;
      roundPeak = Math.max(roundPeak, inflight);
      const row: ToolRow = {
        kind: 'tool', key: 't-' + index, name: event.tool, arg: toolArg(event.argsPreview),
        risk: event.riskLevel, status: 'running', digest: '',
        round: Math.max(1, round), roundParallel: Math.max(roundPeak, peakOf.get(Math.max(1, round)) ?? 0),
      };
      const queue = open.get(event.tool) ?? [];
      queue.push(row);
      open.set(event.tool, queue);
      rows.push(stamp(row));
      return;
    }
    if (event.type === 'tool.end') {
      inflight = Math.max(0, inflight - 1);
      // 取最早的未完成行：同名并发时按调用顺序配对，不会把第一次的结果记到第二次头上
      const row = (open.get(event.tool) ?? [])[0];
      if (row) {
        open.get(event.tool)!.shift();
        row.status = event.status === 'ok' ? 'ok' : 'error';
        row.digest = event.resultDigest;
        row.latencyMs = event.latencyMs;
      } else {
        rows.push(stamp({
          kind: 'tool', key: 't-' + index, name: event.tool, arg: '', risk: '',
          status: event.status === 'ok' ? 'ok' : 'error', digest: event.resultDigest, latencyMs: event.latencyMs,
          round: Math.max(1, round), roundParallel: Math.max(roundPeak, peakOf.get(Math.max(1, round)) ?? 0),
        }));
      }
      return;
    }
    if (event.type === 'citation') {
      // 证据不在流里插行（每来一条就占一块版面）：先攒着，正文结束后合并成一条附在最后
      for (const src of event.sources) addCite(pendingCites, src);
      return;
    }
    if (event.type === 'artifact.created' || event.type === 'artifact.updated') {
      // 同一个产物会连续收到 created / updated：原地更新，不要叠出三张一样的卡
      const exist = rows.find((row): row is ArtifactRow => row.kind === 'artifact' && row.artifact.id === event.artifact.id);
      if (exist) {
        exist.artifact = event.artifact;
      } else {
        rows.push({ kind: 'artifact', key: 'a-' + index, artifact: event.artifact });
      }
      return;
    }
    if (event.type === 'question.required') {
      rows.push({ kind: 'question', key: 'q-' + index, taskId: event.taskId, questions: event.questions });
      return;
    }
    // approval.required 不再投影成 notice：宿主统一用 AgentApprovalCard 渲染确认卡，避免同一条确认出现两次
    if (event.type === 'approval.required') return;
    if (event.type === 'hook.verify') {
      rows.push({ kind: 'notice', key: 'hv-' + index, text: (event.ok ? '✓ 验真通过：' : '⚠ 验真未通过：') + event.target + ' — ' + event.detail });
      return;
    }
    if (event.type === 'context.compacted') {
      rows.push({ kind: 'notice', key: 'cc-' + index, text: '上下文自动压缩：' + event.beforeTokens + ' → ' + event.afterTokens + ' tokens' });
      return;
    }
    if (event.type === 'task.failed' || event.type === 'error') {
      rows.push({ kind: 'error', key: 'e-' + index, text: ('message' in event ? event.message : '') || '执行失败' });
    }
  });

  const text = input.output.trim();
  const summary = input.summary?.trim() ?? '';
  /** tokens 估算：正文 + 工具结果日志按字符折半（与内核 state.tokens 记账口径一致） */
  const estTokens = Math.ceil((text.length + input.events.reduce(
    (sum, event) => sum + (event.type === 'tool.end' ? event.resultDigest.length + 40 : 0), 0,
  )) / 2);
  // 离线脚本模型的输出里混着「准备调用工具…」和工具返回的 JSON：
  // 这些信息工具行已经讲清楚了，正文只留结论，原始输出折起来备查。
  const logish = /准备调用工具|正在处理当前步骤|调用工具/.test(text) || (text.match(/\{"/g)?.length ?? 0) >= 2;
  // 摘要与正文是两个 assistant 行：键必须不同（都用 'as' 会撞 Vue 的 duplicate key）
  if (summary && input.status === 'completed') {
    rows.push({ kind: 'assistant', key: 'as-sum', text: summary, streaming: false, tokens: estTokens });
  }
  if (text) {
    rows.push(logish
      ? { kind: 'raw', key: 'raw', text }
      : { kind: 'assistant', key: 'as', text, streaming: input.busy, tokens: estTokens });
  } else if (summary && input.status === 'completed' && !rows.some((row) => row.kind === 'assistant')) {
    rows.push({ kind: 'assistant', key: 'as-sum', text: summary, streaming: false, tokens: estTokens });
  }

  // 证据统一附在最后：一条「引用 N 条证据」，不再每来一批就插一行
  if (pendingCites.length) rows.push({ kind: 'citation', key: 'cites', sources: pendingCites });

  if (input.error?.trim() && !rows.some((row) => row.kind === 'error')) {
    rows.push({ kind: 'error', key: 'err', text: input.error.trim() });
  }
  return rows;
}

/** 底部一行状态：让用户随时知道「它现在在干什么」，而不是只看到一个转圈 */
export function runningLabel(input: TranscriptInput): string {
  if (!input.busy) {
    if (input.status === 'completed') return '已完成';
    if (input.status === 'failed') return '执行失败';
    if (input.status === 'cancelled') return '已停止';
    return '';
  }
  if (input.stage) return input.stage;
  // 有成员在干活时优先说成员：用户看到的是「谁在做什么」，而不是抽象的「正在处理」
  const activeMember = projectTeam(input.events).find((member) => member.status === 'running');
  if (activeMember) return activeMember.agentName + ' · ' + (activeMember.step || '执行中');
  const doing = input.plan.find((step) => step.status === 'doing');
  return doing ? doing.title : '正在处理';
}