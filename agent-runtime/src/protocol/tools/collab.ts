/** SendMessage / TeamCreate / TeamDelete / SendUserMessage：多智能体通信与面向用户的正式输出通道 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { JsonSchema, ProtocolContext, Tool } from '../types.ts';
import { buildTool } from '../types.ts';
import { agentDir, nextId, now } from '../state.ts';

function teamFilePath(ctx: ProtocolContext, name: string): string {
  const dir = join(agentDir(ctx), 'teams');
  mkdirSync(dir, { recursive: true });
  return join(dir, name.replace(/[^\w.-]+/g, '_') + '.json');
}

function currentTeam(ctx: ProtocolContext): string | undefined {
  const value = ctx.state.config.get('currentTeam');
  return typeof value === 'string' ? value : undefined;
}

export const SendMessageSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['to', 'message'],
  properties: {
    to: { type: 'string', description: '收件人：队友名，或 "*" 广播' },
    summary: { type: 'string', description: '5-10 词摘要（消息为字符串时必填）' },
    message: { description: '消息内容，字符串或结构化对象', oneOf: [{ type: 'string' }, { type: 'object' }] },
  },
};

export const sendMessageTool: Tool<JsonSchema> = buildTool({
  name: 'SendMessage',
  searchHint: 'send messages to agent teammates',
  inputSchema: SendMessageSchema,
  description: () => '向队友发送消息或广播',
  async prompt() {
    return 'to="*" 是广播；单播需要对方在线（由 TeamCreate 建立）。消息会进入会话消息簿，可被审计。';
  },
  async call(args, ctx) {
    const to = String(args.to);
    const message = typeof args.message === 'string' ? args.message : JSON.stringify(args.message);
    const teamName = currentTeam(ctx);
    const team = teamName ? ctx.state.teams.get(teamName) : undefined;
    if (to !== '*' && team && !team.members.some((m) => m.name === to)) {
      return { data: { success: false, message: '收件人不在当前团队：' + to, routing: { sender: ctx.agentId ?? 'main', target: to } } };
    }
    const stamp = now(ctx);
    ctx.state.messages.push({ from: ctx.agentId ?? 'main', to, summary: typeof args.summary === 'string' ? args.summary : undefined, message, at: stamp });
    const routing = { sender: ctx.agentId ?? 'main', target: to, summary: typeof args.summary === 'string' ? args.summary : undefined, content: message };
    if (to === '*') {
      return { data: { success: true, message: '已广播给 ' + (team?.members.length ?? 0) + ' 名队友', recipients: team?.members.map((m) => m.name) ?? [], routing } };
    }
    return { data: { success: true, message: '已发送给 ' + to, routing } };
  },
  toAutoClassifierInput(input) {
    return String(input.to ?? '');
  },
});

export const TeamCreateSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['team_name'],
  properties: {
    team_name: { type: 'string', description: '团队名' },
    description: { type: 'string', description: '团队用途' },
    agent_type: { type: 'string', description: '队长角色类型' },
  },
};

export const teamCreateTool: Tool<JsonSchema> = buildTool({
  name: 'TeamCreate',
  searchHint: 'create a multi-agent swarm team',
  inputSchema: TeamCreateSchema,
  shouldDefer: true,
  description: () => '创建多智能体团队并写入团队文件',
  async prompt() {
    return '团队文件记录队长与成员，SendMessage 依赖它做收件人校验。';
  },
  async call(args, ctx) {
    const requested = String(args.team_name);
    const name = ctx.state.teams.has(requested) ? requested + '-' + nextId(ctx.state, 't') : requested;
    const lead = nextId(ctx.state, 'agent');
    const filePath = teamFilePath(ctx, name);
    const record = {
      name,
      description: typeof args.description === 'string' ? args.description : undefined,
      agentType: typeof args.agent_type === 'string' ? args.agent_type : undefined,
      leadAgentId: lead,
      members: [{ agentId: lead, name: 'lead', role: typeof args.agent_type === 'string' ? args.agent_type : 'lead' }],
      filePath,
    };
    ctx.state.teams.set(name, record);
    ctx.state.config.set('currentTeam', name);
    writeFileSync(filePath, JSON.stringify(record, null, 2), 'utf8');
    return { data: { team_name: name, team_file_path: filePath, lead_agent_id: lead } };
  },
});

export const TeamDeleteSchema: JsonSchema = { type: 'object', additionalProperties: false, properties: {} };

export const teamDeleteTool: Tool<JsonSchema> = buildTool({
  name: 'TeamDelete',
  searchHint: 'disband a swarm team and clean up',
  inputSchema: TeamDeleteSchema,
  shouldDefer: true,
  isDestructive: () => true,
  description: () => '解散当前团队并清理团队状态',
  async call(_args, ctx) {
    const name = currentTeam(ctx);
    if (!name) return { data: { success: false, message: '当前没有团队' } };
    ctx.state.teams.delete(name);
    ctx.state.config.delete('currentTeam');
    return { data: { success: true, message: '已解散团队 ' + name, team_name: name } };
  },
});

export const SendUserMessageSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['message'],
  properties: {
    message: { type: 'string', description: '给用户看的内容，支持 markdown' },
    attachments: { type: 'array', items: { type: 'string' }, description: '随消息展示的附件路径' },
    status: { type: 'string', enum: ['normal', 'proactive'], default: 'normal', description: 'normal=回应，proactive=主动告知' },
  },
};

export const sendUserMessageTool: Tool<JsonSchema> = buildTool({
  name: 'SendUserMessage',
  aliases: ['Brief'],
  searchHint: 'send a message to the user',
  inputSchema: SendUserMessageSchema,
  description: () => '向用户输出正式可见消息（会话最终答复通道）',
  async prompt() {
    return '这是用户真正会看到的消息，不要在中间步骤滥用；proactive 仅用于主动告知进展或阻塞。';
  },
  async call(args, ctx) {
    const message = String(args.message);
    const attachments = (args.attachments as string[] | undefined) ?? [];
    const status = String(args.status ?? 'normal');
    ctx.state.messages.push({ from: ctx.agentId ?? 'main', to: 'user', summary: status, message, at: now(ctx) });
    return {
      data: {
        message,
        attachments: attachments.map((path) => ({ path, size: 0, isImage: /\.(png|jpe?g|gif|webp)$/i.test(path) })),
        sentAt: new Date(now(ctx)).toISOString(),
        status,
      },
    };
  },
  getToolUseSummary(input) {
    return typeof input.message === 'string' ? input.message.slice(0, 40) : null;
  },
});