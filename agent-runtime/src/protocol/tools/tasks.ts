/** TodoWrite / TaskCreate / TaskGet / TaskUpdate / TaskList：清单与任务台账，全部落到会话状态里，可被内核和前端读回 */
import type { JsonSchema, Tool } from '../types.ts';
import { buildTool } from '../types.ts';
import { nextId, now } from '../state.ts';

const TodoItem: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['content', 'status', 'activeForm'],
  properties: {
    content: { type: 'string', minLength: 1, description: '待办内容' },
    status: { type: 'string', enum: ['pending', 'in_progress', 'completed'], description: '状态' },
    activeForm: { type: 'string', minLength: 1, description: '进行中时的进行式描述' },
  },
};

export const TodoWriteSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['todos'],
  properties: { todos: { type: 'array', items: TodoItem, description: '更新后的完整清单' } },
};

export const todoWriteTool: Tool<JsonSchema> = buildTool({
  name: 'TodoWrite',
  searchHint: 'manage the session task checklist',
  inputSchema: TodoWriteSchema,
  shouldDefer: true,
  strict: true,
  description: () => '创建和管理当前会话的任务清单',
  async prompt() {
    return '每次提交完整清单（增量由你负责合并）。全部 completed 时服务端会清空，表示这一轮收口。';
  },
  async call(args, ctx) {
    const key = ctx.agentId ?? 'main';
    const oldTodos = ctx.state.todos.get(key) ?? [];
    const todos = (args.todos as Array<{ content: string; status: 'pending' | 'in_progress' | 'completed'; activeForm: string }>) ?? [];
    const allDone = todos.length > 0 && todos.every((t) => t.status === 'completed');
    const newTodos = allDone ? [] : todos;
    ctx.state.todos.set(key, newTodos);
    const verificationNudgeNeeded = todos.length >= 3 && allDone && !todos.some((t) => /verif|验收|核对/i.test(t.content));
    return {
      data: {
        oldTodos,
        newTodos,
        verificationNudgeNeeded,
        note: '已更新清单：' + todos.length + ' 项' + (allDone ? '（全部完成，已清空）' : ''),
      },
    };
  },
  toAutoClassifierInput(input) {
    return Array.isArray(input.todos) ? 'items:' + input.todos.length : '';
  },
});

export const TaskCreateSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['subject', 'description'],
  properties: {
    subject: { type: 'string', description: '简短标题' },
    description: { type: 'string', description: '要做什么' },
    activeForm: { type: 'string', description: '进行中的进行式描述' },
    metadata: { type: 'object', description: '附加元数据' },
  },
};

export const taskCreateTool: Tool<JsonSchema> = buildTool({
  name: 'TaskCreate',
  searchHint: 'create a task in the task list',
  inputSchema: TaskCreateSchema,
  shouldDefer: true,
  description: () => '新建一条任务',
  async prompt() {
    return '任务用于跨步骤追踪；单步小事用 TodoWrite 就够。';
  },
  async call(args, ctx) {
    const id = nextId(ctx.state, 'task');
    const stamp = now(ctx);
    ctx.state.tasks.set(id, {
      id,
      subject: String(args.subject),
      description: String(args.description),
      activeForm: typeof args.activeForm === 'string' ? args.activeForm : undefined,
      status: 'pending',
      blocks: [],
      blockedBy: [],
      metadata: (args.metadata as Record<string, unknown>) ?? {},
      createdAt: stamp,
      updatedAt: stamp,
      output: '',
      type: 'task',
    });
    return { data: { task: { id, subject: String(args.subject) } } };
  },
});

export const TaskGetSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['taskId'],
  properties: { taskId: { type: 'string', description: '任务 ID' } },
};

export const taskGetTool: Tool<JsonSchema> = buildTool({
  name: 'TaskGet',
  searchHint: 'retrieve a task by ID',
  inputSchema: TaskGetSchema,
  shouldDefer: true,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  description: () => '按 ID 读取任务详情',
  async call(args, ctx) {
    const task = ctx.state.tasks.get(String(args.taskId));
    if (!task) return { data: { task: null, note: '任务不存在：' + String(args.taskId) } };
    return {
      data: {
        task: {
          id: task.id,
          subject: task.subject,
          description: task.description,
          status: task.status,
          blocks: task.blocks,
          blockedBy: task.blockedBy,
          owner: task.owner,
          metadata: task.metadata,
        },
      },
    };
  },
});

export const TaskUpdateSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['taskId'],
  properties: {
    taskId: { type: 'string', description: '任务 ID' },
    subject: { type: 'string', description: '新标题' },
    description: { type: 'string', description: '新描述' },
    activeForm: { type: 'string', description: '进行式描述' },
    status: { type: 'string', enum: ['pending', 'in_progress', 'completed', 'failed', 'stopped', 'deleted'], description: '新状态' },
    addBlocks: { type: 'array', items: { type: 'string' }, description: '本任务阻塞的任务 ID' },
    addBlockedBy: { type: 'array', items: { type: 'string' }, description: '阻塞本任务的任务 ID' },
    owner: { type: 'string', description: '负责人' },
    metadata: { type: 'object', description: '合并进任务的元数据，置 null 表示删除该键' },
  },
};

export const taskUpdateTool: Tool<JsonSchema> = buildTool({
  name: 'TaskUpdate',
  searchHint: 'update a task',
  inputSchema: TaskUpdateSchema,
  shouldDefer: true,
  description: () => '更新任务字段与状态',
  async prompt() {
    return 'status=deleted 是删除动作；addBlocks/addBlockedBy 只追加不覆盖。';
  },
  async call(args, ctx) {
    const id = String(args.taskId);
    const task = ctx.state.tasks.get(id);
    if (!task) return { data: { success: false, taskId: id, updatedFields: [], error: '任务不存在' } };
    const updated: string[] = [];
    const from = task.status;
    if (typeof args.subject === 'string') {
      task.subject = args.subject;
      updated.push('subject');
    }
    if (typeof args.description === 'string') {
      task.description = args.description;
      updated.push('description');
    }
    if (typeof args.activeForm === 'string') {
      task.activeForm = args.activeForm;
      updated.push('activeForm');
    }
    if (typeof args.owner === 'string') {
      task.owner = args.owner;
      updated.push('owner');
    }
    if (typeof args.status === 'string') {
      if (args.status === 'deleted') {
        ctx.state.tasks.delete(id);
        return { data: { success: true, taskId: id, updatedFields: ['deleted'], statusChange: { from, to: 'deleted' } } };
      }
      task.status = args.status as typeof task.status;
      updated.push('status');
    }
    if (Array.isArray(args.addBlocks)) {
      task.blocks = [...new Set([...task.blocks, ...(args.addBlocks as string[])])];
      updated.push('blocks');
    }
    if (Array.isArray(args.addBlockedBy)) {
      task.blockedBy = [...new Set([...task.blockedBy, ...(args.addBlockedBy as string[])])];
      updated.push('blockedBy');
    }
    if (args.metadata && typeof args.metadata === 'object') {
      for (const [key, value] of Object.entries(args.metadata as Record<string, unknown>)) {
        if (value === null) delete task.metadata[key];
        else task.metadata[key] = value;
      }
      updated.push('metadata');
    }
    task.updatedAt = now(ctx);
    return {
      data: {
        success: true,
        taskId: id,
        updatedFields: updated,
        ...(updated.includes('status') ? { statusChange: { from, to: task.status } } : {}),
      },
    };
  },
});

export const TaskListSchema: JsonSchema = { type: 'object', additionalProperties: false, properties: {} };

export const taskListTool: Tool<JsonSchema> = buildTool({
  name: 'TaskList',
  searchHint: 'list all tasks',
  inputSchema: TaskListSchema,
  shouldDefer: true,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  description: () => '列出全部任务及状态',
  async call(_args, ctx) {
    const tasks = [...ctx.state.tasks.values()].map((task) => ({
      id: task.id,
      subject: task.subject,
      status: task.status,
      owner: task.owner,
      blockedBy: task.blockedBy,
      type: task.type,
    }));
    return { data: { tasks, count: tasks.length } };
  },
});