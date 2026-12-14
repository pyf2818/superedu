/**
 * Transcript 投影：把 SSE 事件流折叠成「人能顺着读」的对话行。
 * 参考成熟 Agent 产品的做法——用户消息一条对比色行、工具调用一行原地更新、
 * 结果用 ⎿ 挂在下面、产物与证据内联，而不是各占一块面板。
 * 这里只做纯函数，渲染在 AgentThread.vue，便于单测（tools/transcript-test.mjs）。
 */
import type { AgentEvent, AgentQuestion, ArtifactRef, Citation, PlanStep, TaskStatus } from '@superedu/sdk';

export interface UserRow { kind: 'user'; key: string; text: string; at?: number }
export interface AssistantRow { kind: 'assistant'; key: string; text: string; streaming: boolean }
export interface ToolRow {
  kind: 'tool'; key: string; name: string; arg: string; risk: string;
  status: 'running' | 'ok' | 'error'; digest: string; latencyMs?: number;
}
export interface TeamMemberState {
  agentId: string;
  agentName: string;
  role: string;
  steps: string[];
  status: 'idle' | 'running' | 'ok' | 'blocked';
  step: string;
  line: string;
  delivered: number;
}
export interface TeamRow { kind: 'team'; key: string; members: TeamMemberState[] }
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

/** 团队投影：分派事件建成员，start/progress/done 逐条折叠成状态（界面与状态机共用同一份） */
export function projectTeam(events: AgentEvent[]): TeamMemberState[] {
  const members: TeamMemberState[] = [];
  for (const event of events) {
    if (event.type === 'subagent.plan') {
      members.length = 0;
      for (const member of event.team) {
        members.push({
          agentId: member.agentId, agentName: member.agentName, role: member.role,
          steps: member.steps, status: 'idle', step: '', line: '', delivered: 0,
        });
      }
      continue;
    }
    if (event.type === 'subagent.start') {
      const hit = members.find((m) => m.agentId === event.agentId);
      if (hit) {
        hit.status = 'running';
        hit.step = event.stepTitle;
        hit.line = '';
      } else {
        members.push({ agentId: event.agentId, agentName: event.agentName, role: event.role, steps: [event.stepTitle], status: 'running', step: event.stepTitle, line: '', delivered: 0 });
      }
      continue;
    }
    if (event.type === 'subagent.progress') {
      const hit = members.find((m) => m.agentId === event.agentId);
      if (hit) hit.line = event.line;
      continue;
    }
    if (event.type === 'subagent.done') {
      const hit = members.find((m) => m.agentId === event.agentId);
      if (hit) {
        hit.status = event.status === 'ok' ? 'ok' : 'blocked';
        hit.line = event.digest;
        hit.delivered += event.artifacts.length;
      }
    }
  }
  return members;
}

export function projectTranscript(input: TranscriptInput): TranscriptRow[] {
  const rows: TranscriptRow[] = [];

  // 多轮对话：每轮单独投影后按顺序拼起来。
  // 计划是整个任务一份（内核把追问也规划成了计划里的新步骤），所以只渲染一次。
  const turnList = input.turns;
  if (turnList?.length) {
    if (input.plan.length) {
      const done = input.plan.filter((s) => s.status === 'done').length;
      const active = input.plan.find((s) => s.status === 'doing')?.title ?? '';
      rows.push({ kind: 'plan', key: 'plan', total: input.plan.length, done, active, steps: input.plan });
    }
    turnList.forEach((turn, index) => {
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
        busy: index === turnList.length - 1 ? input.busy : false,
        stage: '',
      });
      // 每轮的行 key 都要加轮次前缀：不同轮的 key 会重复（都是 u-0 / as / t-0），撞 key 会让 Vue 错渲
      for (const row of turnRows) rows.push({ ...row, key: 'r' + index + '-' + row.key });
    });
    if (input.error?.trim()) rows.push({ kind: 'error', key: 'err', text: input.error.trim() });
    return rows;
  }

  const open = new Map<string, ToolRow>();

  if (input.prompt.trim()) rows.push({ kind: 'user', key: 'u-0', text: input.prompt.trim() });

  if (input.plan.length) {
    const done = input.plan.filter((s) => s.status === 'done').length;
    const active = input.plan.find((s) => s.status === 'doing')?.title ?? '';
    rows.push({ kind: 'plan', key: 'plan', total: input.plan.length, done, active, steps: input.plan });
  }

  // 团队：分派之后紧跟一行「谁负责什么」，读起来才知道这一步是谁干的
  const team = projectTeam(input.events);
  if (team.length) rows.push({ kind: 'team', key: 'team', members: team });

  input.events.forEach((event, index) => {
    if (event.type === 'tool.start') {
      const row: ToolRow = {
        kind: 'tool', key: 't-' + index, name: event.tool, arg: toolArg(event.argsPreview),
        risk: event.riskLevel, status: 'running', digest: '',
      };
      open.set(event.tool, row);
      rows.push(row);
      return;
    }
    if (event.type === 'tool.end') {
      const row = open.get(event.tool);
      if (row) {
        row.status = event.status === 'ok' ? 'ok' : 'error';
        row.digest = event.resultDigest;
        row.latencyMs = event.latencyMs;
      } else {
        rows.push({
          kind: 'tool', key: 't-' + index, name: event.tool, arg: '', risk: '',
          status: event.status === 'ok' ? 'ok' : 'error', digest: event.resultDigest, latencyMs: event.latencyMs,
        });
      }
      return;
    }
    if (event.type === 'citation') {
      if (event.sources.length) rows.push({ kind: 'citation', key: 'c-' + index, sources: event.sources });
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
    if (event.type === 'approval.required') {
      rows.push({ kind: 'notice', key: 'n-' + index, text: '需要你确认：' + event.action });
      return;
    }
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
  // 离线脚本模型的输出里混着「准备调用工具…」和工具返回的 JSON：
  // 这些信息工具行已经讲清楚了，正文只留结论，原始输出折起来备查。
  const logish = /准备调用工具|正在处理当前步骤|调用工具/.test(text) || (text.match(/\{"/g)?.length ?? 0) >= 2;
  if (summary && input.status === 'completed') {
    rows.push({ kind: 'assistant', key: 'as', text: summary, streaming: false });
  }
  if (text) {
    rows.push(logish
      ? { kind: 'raw', key: 'raw', text }
      : { kind: 'assistant', key: 'as', text, streaming: input.busy });
  } else if (summary && input.status === 'completed' && !rows.some((row) => row.kind === 'assistant')) {
    rows.push({ kind: 'assistant', key: 'as', text: summary, streaming: false });
  }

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