/** CronCreate / CronDelete / CronList / RemoteTrigger：定时触发与远端触发器。解析与持久化统一走 cron-core，与调度器同源 */
import type { JsonSchema, Tool } from '../types.ts';
import { buildTool } from '../types.ts';
import { nextId, now, type CronEntry } from '../state.ts';
import { allCronEntries, humanSchedule, nextRunAt, persistCron } from '../cron-core.ts';

export { nextRunAt } from '../cron-core.ts';

export const CronCreateSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['cron', 'prompt'],
  properties: {
    cron: { type: 'string', description: '5 段 cron 表达式（本地时间）' },
    prompt: { type: 'string', description: '每次触发时要执行的提示词' },
    recurring: { type: 'boolean', default: true, description: 'true=重复；false=只触发一次后删除' },
    durable: { type: 'boolean', default: false, description: 'true=落盘并在重启后仍有效' },
  },
};

export const cronCreateTool: Tool<JsonSchema> = buildTool({
  name: 'CronCreate',
  searchHint: 'schedule a recurring or one-shot prompt',
  inputSchema: CronCreateSchema,
  shouldDefer: true,
  description: () => '注册定时任务',
  async prompt() {
    return '表达式不存在触发点会直接失败；一次性任务用 recurring=false。durable=true 会写 .agent/scheduled_tasks.json。';
  },
  async call(args, ctx) {
    const cron = String(args.cron);
    const recurring = args.recurring !== false;
    const entry: CronEntry = {
      id: nextId(ctx.state, 'cron'),
      cron,
      prompt: String(args.prompt),
      recurring,
      durable: args.durable === true,
      humanSchedule: humanSchedule(cron, recurring),
      createdAt: now(ctx),
      nextRunAt: nextRunAt(cron, now(ctx)),
    };
    ctx.state.cron.set(entry.id, entry);
    if (entry.durable) persistCron(ctx);
    return { data: { id: entry.id, humanSchedule: entry.humanSchedule, recurring, durable: entry.durable, nextRunAt: entry.nextRunAt } };
  },
});

export const CronDeleteSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: { id: { type: 'string', description: '定时任务 ID' } },
};

export const cronDeleteTool: Tool<JsonSchema> = buildTool({
  name: 'CronDelete',
  searchHint: 'delete a scheduled prompt',
  inputSchema: CronDeleteSchema,
  shouldDefer: true,
  isDestructive: () => true,
  description: () => '删除定时任务',
  async call(args, ctx) {
    const id = String(args.id);
    const existed = ctx.state.cron.delete(id);
    persistCron(ctx);
    if (!existed) return { data: { success: false, message: '定时任务不存在：' + id } };
    return { data: { success: true, message: '已删除定时任务 ' + id } };
  },
});

export const CronListSchema: JsonSchema = { type: 'object', additionalProperties: false, properties: {} };

export const cronListTool: Tool<JsonSchema> = buildTool({
  name: 'CronList',
  searchHint: 'list scheduled prompts',
  inputSchema: CronListSchema,
  shouldDefer: true,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  description: () => '列出全部定时任务',
  async call(_args, ctx) {
    const entries = allCronEntries(ctx);
    return { data: { count: entries.length, tasks: entries } };
  },
});

export const RemoteTriggerSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['action'],
  properties: {
    action: { type: 'string', enum: ['list', 'get', 'create', 'update', 'run'], description: '动作' },
    trigger_id: { type: 'string', pattern: '^[\\w-]+$', description: 'get/update/run 必填' },
    body: { type: 'object', description: 'create/update 的 JSON 体' },
  },
};

export const remoteTriggerTool: Tool<JsonSchema> = buildTool({
  name: 'RemoteTrigger',
  searchHint: 'manage scheduled remote agent triggers',
  inputSchema: RemoteTriggerSchema,
  shouldDefer: true,
  description: () => '管理远端定时触发器',
  async prompt() {
    return '需要配置 deps.triggers（网关地址与令牌）；未配置时明确失败，不会假装调用成功。';
  },
  async call(args, ctx) {
    const gateway = ctx.deps.triggers;
    if (!gateway) throw new Error('远端触发器网关未配置：请注入 deps.triggers');
    const action = String(args.action);
    const id = typeof args.trigger_id === 'string' ? args.trigger_id : '';
    if (action !== 'list' && action !== 'create' && !id) throw new Error('action=' + action + ' 需要 trigger_id');
    const method = action === 'list' || action === 'get' ? 'GET' : action === 'run' ? 'POST' : 'PUT';
    const url = gateway.baseUrl.replace(/\/$/, '') + '/triggers' + (id ? '/' + id : '') + (action === 'run' ? '/run' : '');
    const res = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json', ...(gateway.token ? { authorization: 'Bearer ' + gateway.token } : {}) },
      body: method === 'GET' ? undefined : JSON.stringify(args.body ?? {}),
    });
    return { data: { status: res.status, json: (await res.text()).slice(0, 20_000), action } };
  },
});