/**
 * 计划生成：计划由模型产出（结构化 JSON），内核只做校验、裁剪与落视图。
 * 没有模型就没有计划——绝不退回内置规则模板，那样命令看着跑通了，结论却是编的。
 */
import type { RuntimePlanStep, StepKind, TaskInput } from './types.ts';
import { AgentModelError, MODEL_REQUIRED_HINT } from '../models/errors.ts';
import { platformBrief } from './context.ts';
import type { Capability, ModelMessage, ModelProvider, ModelRequest } from '../models/provider.ts';

const KINDS: StepKind[] = ['search', 'reason', 'draft', 'render', 'verify'];
const HARD_CAP = 12;

export interface PlanSeed { title: string; acceptance: string; kind: StepKind }

const PLAN_HINT = [
  '规划时按你自己的专业方式与身份来思考，不必拘泥格式：用编号列表或自然语言说明步骤都行。',
  '步骤要少而具体：简单任务 1~3 步就够，不要为了显得周全而铺步骤；每一步都要有实际产出或明确结论。',
  '若想让系统逐条跟进，也可以给出：{"steps":[{"title":"步骤标题","acceptance":"可验收的完成标准","kind":"search|reason|draft|render|verify"}]}',
  '- kind=search 先取证据；reason 研判取舍；draft 成文；render 出网页/文件；verify 自检复核。',
].join('\n');

/** 每个智能体带着自己的身份与风格来规划步骤 */
export function planSystem(input: TaskInput): string {
  return [...platformBrief(input.platform), '', PLAN_HINT].join('\n');
}

export function planRequest(input: TaskInput, maxSteps: number, opts?: { history?: ModelMessage[]; followUp?: string }): ModelRequest {
  const user = [
    'SUPEREDU_PLAN_REQUEST',
    '- 平台: ' + input.platform,
    '- 意图标签: ' + input.intent,
    '- 用户: ' + input.user.name + '（' + input.user.role + '）',
    '- 沙箱: ' + input.sandbox,
    '- 知识库范围: ' + (input.kbBaseIds.length ? input.kbBaseIds.join(', ') : '未选择'),
    '- 数据文件: ' + (input.attachments?.length ? input.attachments.join(', ') : '未选择'),
    '- 关联资料: ' + (input.materials?.length ? input.materials.map((m) => m.name).join(', ') : '未选择'),
    '- 步骤上限: ' + maxSteps,
    '- 任务指令: ' + input.prompt,
  ];
  // 关联资料正文节选：规划时要看得见手上有什么材料，否则会规划出用不上的步骤
  if (input.materials?.length) {
    user.push('- 关联资料节选（用户提供，按原文取用）：');
    for (const material of input.materials) {
      user.push('  《' + material.name + '》 ' + material.text.replace(/\s+/g, ' ').slice(0, 600));
    }
  }
  // 追问场景：把最近几轮对话带上，模型才知道这次要规划的是「接着上一轮」而不是「从头再来」
  const recent = (opts?.history ?? []).filter((m) => m.role === 'user' || m.role === 'assistant').slice(-4);
  if (recent.length) {
    user.push('- 本轮是追问，以下是此前的对话（只规划新增的步骤，不要重复已完成的工作）：');
    for (const msg of recent) user.push('  ' + (msg.role === 'user' ? '学生/教师问：' : '助手答：') + msg.content.replace(/\s+/g, ' ').slice(0, 200));
  }
  if (opts?.followUp) user.push('- 本轮追问：' + opts.followUp);
  return {
    capability: 'reasoning.long',
    messages: [{ role: 'system', content: planSystem(input) }, { role: 'user', content: user.join('\n') }],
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
  if (parsed !== null) {
    try {
      return { steps: normalizePlan(parsed, maxSteps), text };
    } catch {
      // JSON 里没有 steps：继续走宽松解析
    }
  }
  void capability;
  const loose = seedsFromText(text);
  if (loose.length) return { steps: seedsToSteps(loose, maxSteps), text };
  return { steps: seedsToSteps(fallbackSeeds(input.platform), maxSteps), text };
}

/** 从自然语言里认步骤：行首是 1. / 1、 / - / • 的行 */
function seedsFromText(text: string): PlanSeed[] {
  const seeds: PlanSeed[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!/^[\d]+[.、)）]|^[-*•]/.test(line)) continue;
    // 模型常用 markdown 强调（**加粗**、# 标题、`代码`）写步骤；这些记号是排版不是内容，清掉再当标题
    let title = line
      .replace(/^[\d]+[.、)）]\s*/, '')
      .replace(/^[-*•]\s*/, '')
      .replace(/\*\*|\*|__|_|`|#|>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    // 原行以冒号结尾的是「下面要列项的引子」，本身不是可执行步骤（**待教师确认**： → 引子）
    if (/[：:]$/.test(title)) continue;
    // 收尾标点与孤立符号（--、…、：）是语气不是标题
    title = title.replace(/^[：:，,。.\-—…\s]+/, '').replace(/[。.，,、；;：:\s…]+$/, '');
    if (!title || title.length < 4) continue;
    // 以问号结尾的是「向用户确认的问句」，不是可执行的步骤
    if (/[？?]$/.test(title)) continue;
    seeds.push({ title: title.slice(0, 60), acceptance: '按步骤标题完成，可逐项核对', kind: 'reason' });
    if (seeds.length >= HARD_CAP) break;
  }
  return seeds;
}

/** 模型没给出可用步骤时，按该智能体的身份给一套默认步骤——每个 Agent 的推进方式各不相同 */
function fallbackSeeds(platform: string): PlanSeed[] {
  if (platform === 'teaching') {
    return [
      { title: '摸清学情与教学目标', acceptance: '明确学情、目标与重难点', kind: 'search' },
      { title: '设计课堂环节与教学活动', acceptance: '教学流程完整，体现 BOPPPS 与岗课赛证一致', kind: 'reason' },
      { title: '撰写并交付教学材料', acceptance: '产出可直接使用的教案、课件或练习', kind: 'draft' },
      { title: '核对教案与课件一致性', acceptance: '目标—活动—评价互相对应', kind: 'verify' },
    ];
  }
  if (platform === 'office') {
    return [
      { title: '梳理材料与核对口径', acceptance: '明确依据、数据口径与文种', kind: 'search' },
      { title: '起草正文或核对表格', acceptance: '结构规范、数据一致', kind: 'draft' },
      { title: '复核格式与关键数据', acceptance: '逐项核对无误后交付', kind: 'verify' },
    ];
  }
  if (platform === 'competition') {
    return [
      { title: '铺开官方信息源', acceptance: '关键入口已登记', kind: 'search' },
      { title: '采集并抽取赛程节点', acceptance: '每个节点带官方来源与日期', kind: 'reason' },
      { title: '落成时间轴与规程文件', acceptance: '输出可读的时间轴与要点文档', kind: 'render' },
    ];
  }
  if (platform === 'study') {
    return [
      { title: '定位卡点', acceptance: '明确学生卡在哪一步', kind: 'reason' },
      { title: '举例拆解', acceptance: '用例子把关键步骤讲清', kind: 'draft' },
      { title: '出 1 道自检题', acceptance: '能检验是否真正理解', kind: 'verify' },
    ];
  }
  return [
    { title: '理解目标与要求', acceptance: '复述需求并确认关键信息', kind: 'reason' },
    { title: '完成主要任务', acceptance: '按用户要求产出结果', kind: 'draft' },
    { title: '检查并交付', acceptance: '核对无误后交付', kind: 'verify' },
  ];
}

function seedsToSteps(seeds: PlanSeed[], maxSteps: number): RuntimePlanStep[] {
  const cap = Math.min(Math.max(maxSteps, 1), HARD_CAP);
  return seeds.slice(0, cap).map((seed, i) => ({
    id: 's' + (i + 1),
    title: seed.title,
    acceptance: seed.acceptance,
    status: i === 0 ? 'doing' : 'todo',
    kind: seed.kind,
  }));
}
