/** AskUserQuestion / EnterPlanMode / ExitPlanMode / Config / StructuredOutput / ToolSearch：人机交互与自省类工具 */
import { existsSync, readFileSync } from 'node:fs';
import type { JsonSchema, Question, Tool } from '../types.ts';
import { buildTool } from '../types.ts';
import { planFilePath, readConfig, writeConfig } from '../state.ts';
import { deferredToolNames, searchToolSpace } from '../tool-space.ts';

const OptionSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  // description 在 Claude Code 原型里是必填，但模型经常只给 label 就直接提问。
  // 这里放宽成可选：选项说明是锦上添花，不该让整次提问因为缺一句说明就失败。
  required: ['label'],
  properties: {
    label: { type: 'string', description: '选项显示文本（1-5 词）' },
    description: { type: 'string', description: '选项含义与影响（可选）' },
  },
};

export const AskUserQuestionSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['questions'],
  properties: {
    questions: {
      type: 'array',
      minItems: 1,
      maxItems: 4,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['question', 'header', 'options'],
        properties: {
          question: { type: 'string', description: '完整问题，以问号结尾' },
          header: { type: 'string', description: '短标签（≤12 字符）' },
          options: { type: 'array', minItems: 2, maxItems: 4, items: OptionSchema, description: '2-4 个互斥选项' },
          multiSelect: { type: 'boolean', default: false, description: '是否允许多选' },
        },
      },
      description: '要问的问题（1-4 个）',
    },
    answers: { type: 'object', description: '由交互层回填的答案' },
  },
};

export const askUserQuestionTool: Tool<JsonSchema> = buildTool({
  name: 'AskUserQuestion',
  searchHint: 'prompt the user with a multiple-choice question',
  inputSchema: AskUserQuestionSchema,
  requiresUserInteraction: () => true,
  interruptBehavior: () => 'cancel',
  description: () => '向用户提出单选/多选题，拿到明确答案再继续',
  async prompt() {
    return '只在关键分叉上问，一次最多 4 题；每题 2-4 个互斥选项，不要自己加「其他」。没有交互通道时会明确失败。';
  },
  async validateInput(args) {
    const questions = (args.questions as Question[]) ?? [];
    const texts = questions.map((q) => q.question);
    if (new Set(texts).size !== texts.length) return { result: false, message: '问题文本必须互不相同', errorCode: 400 };
    for (const q of questions) {
      const labels = (q.options ?? []).map((o) => o.label);
      if (new Set(labels).size !== labels.length) return { result: false, message: '同一题内选项文本必须互不相同', errorCode: 400 };
    }
    return { result: true };
  },
  async call(args, ctx) {
    const ask = ctx.deps.ask;
    if (!ask) throw new Error('没有交互通道：无法向用户提问（非交互模式下应改用默认值并说明假设）');
    const questions = (args.questions as Question[]) ?? [];
    const answers = await ask(questions, ctx.taskId);
    return { data: { questions, answers, annotations: {} } };
  },
});

export const EnterPlanModeSchema: JsonSchema = { type: 'object', additionalProperties: false, properties: {} };

export const enterPlanModeTool: Tool<JsonSchema> = buildTool({
  name: 'EnterPlanMode',
  searchHint: 'switch to plan mode before coding',
  inputSchema: EnterPlanModeSchema,
  shouldDefer: true,
  description: () => '进入计划模式：先出方案，经确认后再动手',
  async prompt() {
    return '复杂改动前先进入计划模式，避免边写边改。退出用 ExitPlanMode 提交计划。';
  },
  async call(_args, ctx) {
    ctx.permissionMode = 'plan';
    ctx.state.config.set('permissionMode', 'plan');
    return { data: { message: '已进入计划模式：只做调研与方案，写操作需先经 ExitPlanMode 提交计划' } };
  },
});

export const ExitPlanModeSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    allowedPrompts: { type: 'array', items: { type: 'object' }, description: '实施计划所需的权限类别' },
  },
};

export const exitPlanModeTool: Tool<JsonSchema> = buildTool({
  name: 'ExitPlanMode',
  searchHint: 'present plan for approval and start coding',
  inputSchema: ExitPlanModeSchema,
  shouldDefer: true,
  description: () => '提交计划并请求离开计划模式',
  async prompt() {
    return '计划正文写在 .agent/plans/plan.md，本工具负责把它呈现给用户并请求批准。';
  },
  async call(_args, ctx) {
    const filePath = planFilePath(ctx, 'plan');
    const plan = existsSync(filePath) ? readFileSync(filePath, 'utf8') : '';
    if (!plan.trim()) throw new Error('还没有计划文件：请先写入 ' + filePath);
    ctx.permissionMode = 'default';
    ctx.state.config.set('permissionMode', 'default');
    ctx.state.plans.set('plan', { content: plan, filePath, updatedAt: Date.now() });
    return { data: { plan, isAgent: Boolean(ctx.agentId), filePath, hasTaskTool: true } };
  },
});

export const ConfigSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['setting'],
  properties: {
    setting: { type: 'string', description: '配置键，如 model / theme / permissions.defaultMode' },
    value: { description: '新值；省略表示读取', oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }] },
  },
};

export const configTool: Tool<JsonSchema> = buildTool({
  name: 'Config',
  searchHint: 'get or set runtime settings',
  inputSchema: ConfigSchema,
  isDestructive: (input) => input.value !== undefined,
  description: () => '读取或修改运行时配置',
  async prompt() {
    return '配置落 .agent/config.json，可被人直接查看与回滚；省略 value 即读取。';
  },
  async call(args, ctx) {
    const setting = String(args.setting);
    const current = readConfig(ctx);
    const previous = current[setting];
    if (args.value === undefined) {
      return { data: { success: true, operation: 'get', setting, value: previous ?? null } };
    }
    const next = { ...current, [setting]: args.value };
    writeConfig(ctx, next);
    ctx.state.config.set(setting, args.value);
    return { data: { success: true, operation: 'set', setting, previousValue: previous ?? null, newValue: args.value } };
  },
});

export const StructuredOutputSchema: JsonSchema = {
  type: 'object',
  additionalProperties: true,
  description: '任意结构化结果，字段由调用方约定',
};

export const structuredOutputTool: Tool<JsonSchema> = buildTool({
  name: 'StructuredOutput',
  searchHint: 'return the final response as structured JSON',
  inputSchema: StructuredOutputSchema,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  description: () => '按请求的结构返回最终结果（非交互场景使用）',
  async prompt() {
    return '非交互任务结束前调用一次，把结果作为结构化 JSON 交给调用方。';
  },
  async call(args, ctx) {
    ctx.state.structured = args;
    return { data: JSON.stringify(args) };
  },
});

export const ToolSearchSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['query'],
  properties: {
    query: { type: 'string', description: '关键词，或 "select:<tool_name>" 直接选中' },
    max_results: { type: 'number', default: 5, description: '最多返回条数（默认 5）' },
  },
};

export const toolSearchTool: Tool<JsonSchema> = buildTool({
  name: 'ToolSearch',
  searchHint: 'find deferred tools by keyword',
  inputSchema: ToolSearchSchema,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  description: () => '在延迟加载的工具里检索可用工具',
  async prompt() {
    return '不知道有哪些工具时先搜："select:Read" 直接选，其他按关键词匹配名字与能力描述。';
  },
  async call(args) {
    const limit = typeof args.max_results === 'number' ? args.max_results : 5;
    const matches = searchToolSpace(String(args.query), limit).map((m) => m.name);
    return { data: { matches, query: String(args.query), total_deferred_tools: deferredToolNames().length } };
  },
});