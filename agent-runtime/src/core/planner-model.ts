/**
 * 计划生成：计划由模型产出（结构化 JSON），内核只做校验、裁剪与落视图。
 * 没有模型就没有计划——绝不退回内置规则模板，那样命令看着跑通了，结论却是编的。
 */
import type { RuntimePlanStep, StepKind, TaskInput } from './types.ts';
import { AgentModelError, MODEL_REQUIRED_HINT } from '../models/errors.ts';
import type { Capability, ModelMessage, ModelProvider, ModelRequest } from '../models/provider.ts';

const KINDS: StepKind[] = ['search', 'reason', 'draft', 'render', 'verify'];
const HARD_CAP = 12;

export interface PlanSeed { title: string; acceptance: string; kind: StepKind }

const PLAN_SYSTEM = [
  '你是任务规划器，只输出 JSON，不要任何解释文字。',
  '输出格式：{"steps":[{"title":"步骤标题","acceptance":"可验收的完成标准","kind":"search|reason|draft|render|verify"}]}',
  '规则：',
  '- kind=search 表示先取证据；reason 表示研判取舍；draft 表示成文；render 表示出网页/文件；verify 表示自检与复核。',
  '- 每步只有一个可判定的验收标准，写成「含/不少于/逐条对齐」这类能核对的表述。',
  '- 步骤数不超过用户给出的上限；检索类任务必须先有 search 步骤，产生产物的任务必须有 verify 步骤收尾。',
  '- 不要输出 TODO、占位符或后续再补的说明。',
].join('\n');

export function planRequest(input: TaskInput, maxSteps: number, opts?: { history?: ModelMessage[]; followUp?: string }): ModelRequest {
  const user = [
    'SUPEREDU_PLAN_REQUEST',
    '- 平台: ' + input.platform,
    '- 意图标签: ' + input.intent,
    '- 用户: ' + input.user.name + '（' + input.user.role + '）',
    '- 沙箱: ' + input.sandbox,
    '- 知识库范围: ' + (input.kbBaseIds.length ? input.kbBaseIds.join(', ') : '未选择'),
    '- 数据文件: ' + (input.attachments?.length ? input.attachments.join(', ') : '未选择'),
    '- 步骤上限: ' + maxSteps,
    '- 任务指令: ' + input.prompt,
  ];
  // 追问场景：把最近几轮对话带上，模型才知道这次要规划的是「接着上一轮」而不是「从头再来」
  const recent = (opts?.history ?? []).filter((m) => m.role === 'user' || m.role === 'assistant').slice(-4);
  if (recent.length) {
    user.push('- 本轮是追问，以下是此前的对话（只规划新增的步骤，不要重复已完成的工作）：');
    for (const msg of recent) user.push('  ' + (msg.role === 'user' ? '学生/教师问：' : '助手答：') + msg.content.replace(/\s+/g, ' ').slice(0, 200));
  }
  if (opts?.followUp) user.push('- 本轮追问：' + opts.followUp);
  return {
    capability: 'reasoning.long',
    messages: [{ role: 'system', content: PLAN_SYSTEM }, { role: 'user', content: user.join('\n') }],
    tools: [],
    maxOutputTokens: 1200,
  };
}

/** 从模型输出里取出第一个完整 JSON 对象：允许 ```json 围栏与前后解释，拿不到就返回 null */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced?.[1] ?? text;
  const start = body.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < body.length; i += 1) {
    const ch = body[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(body.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/** 校验并归一：字段不合规就按规则改写，整份不可用则抛 plan_invalid（不猜、不补） */
export function normalizePlan(raw: unknown, maxSteps: number): RuntimePlanStep[] {
  const container = raw as { steps?: unknown } | null;
  const list = Array.isArray(container?.steps) ? (container!.steps as unknown[]) : [];
  const seeds: PlanSeed[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const row = item as { title?: unknown; acceptance?: unknown; kind?: unknown };
    const title = typeof row.title === 'string' ? row.title.replace(/\s+/g, ' ').trim() : '';
    if (!title || seen.has(title)) continue;
    seen.add(title);
    const acceptance = typeof row.acceptance === 'string' && row.acceptance.trim() ? row.acceptance.trim() : '按步骤标题完成，可逐项核对';
    const kind = (KINDS as string[]).includes(String(row.kind)) ? (row.kind as StepKind) : 'reason';
    seeds.push({ title: title.slice(0, 80), acceptance: acceptance.slice(0, 160), kind });
  }
  if (!seeds.length) {
    throw new AgentModelError('plan_invalid', '模型没有给出可用的计划（steps 为空或格式不合规），任务未执行', '换个说法重试，或在设置里换用能力更强的模型', true);
  }
  const cap = Math.min(Math.max(maxSteps, 1), HARD_CAP);
  return seeds.slice(0, cap).map((seed, i) => ({
    id: 's' + (i + 1),
    title: seed.title,
    acceptance: seed.acceptance,
    status: i === 0 ? 'doing' : 'todo',
    kind: seed.kind,
  }));
}

export interface PlanOutcome { steps: RuntimePlanStep[]; text: string }

/** 让模型出计划：provider 由调用方按能力位选好，这里不做兜底 */
export async function planWithModel(params: {
  provider: ModelProvider | undefined;
  capability: Capability;
  input: TaskInput;
  maxSteps?: number;
  /** 追问场景：已有对话历史与本轮追问，让模型规划的是「接着上一轮」 */
  history?: ModelMessage[];
  followUp?: string;
  onDelta?: (text: string) => void;
}): Promise<PlanOutcome> {
  const { provider, capability, input, onDelta } = params;
  if (!provider) throw new AgentModelError('model_required', '未配置可用模型，无法生成执行计划', MODEL_REQUIRED_HINT);
  const maxSteps = Math.min(params.maxSteps ?? 8, HARD_CAP);
  let text = '';
  let failure = '';
  for await (const chunk of provider.stream(planRequest(input, maxSteps, { history: params.history, followUp: params.followUp }))) {
    if (chunk.type === 'delta') {
      text += chunk.text;
      onDelta?.(chunk.text);
    } else if (chunk.type === 'done' && chunk.reason === 'error') {
      failure = chunk.message ?? '模型调用失败';
    }
  }
  if (failure) throw new AgentModelError('model_error', '计划生成失败：' + failure, '检查模型服务是否在线、密钥与模型名是否正确', true);
  const parsed = extractJson(text);
  if (parsed === null) {
    throw new AgentModelError('plan_invalid', '模型输出里没有可解析的计划 JSON', '换用支持结构化输出/工具调用的模型，或把指令写得更具体', true);
  }
  void capability;
  return { steps: normalizePlan(parsed, maxSteps), text };
}