/** EnterWorktree / ExitWorktree：在隔离副本里干活，不污染主工作区。全部通过真实 git 命令完成 */
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import type { JsonSchema, ProtocolContext, Tool } from '../types.ts';
import { buildTool } from '../types.ts';
import { now } from '../state.ts';

function git(ctx: ProtocolContext, args: string[]): { code: number; out: string; err: string } {
  const res = spawnSync('git', args, { cwd: ctx.workspaceRoot, encoding: 'utf8', windowsHide: true });
  return { code: res.status ?? 1, out: res.stdout ?? '', err: res.stderr ?? '' };
}

function slugOf(name: string): string {
  return name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'wt';
}

export const EnterWorktreeSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', description: 'worktree 名称，可省略（随机生成）' },
  },
};

export const enterWorktreeTool: Tool<JsonSchema> = buildTool({
  name: 'EnterWorktree',
  searchHint: 'create an isolated git worktree',
  inputSchema: EnterWorktreeSchema,
  isDestructive: () => false,
  description: () => '创建隔离的 git worktree 并切换进去',
  async prompt() {
    return '大改动前用 worktree 隔离；退出时 keep 保留分支，remove 会删掉工作树与分支。';
  },
  async call(args, ctx) {
    const check = git(ctx, ['rev-parse', '--is-inside-work-tree']);
    if (check.code !== 0) throw new Error('当前目录不是 git 仓库，无法创建 worktree');
    const name = slugOf(typeof args.name === 'string' && args.name ? args.name : 'wt-' + now(ctx).toString(36));
    const path = join(ctx.workspaceRoot, '.agent', 'worktrees', name);
    if (existsSync(path)) throw new Error('worktree 已存在：' + path);
    const branch = 'agent/' + name;
    const created = git(ctx, ['worktree', 'add', '-b', branch, path, 'HEAD']);
    if (created.code !== 0) throw new Error('创建 worktree 失败：' + (created.err || created.out).trim());
    ctx.state.worktrees.set(name, { name, path, branch, originalCwd: ctx.workspaceRoot, createdAt: now(ctx) });
    ctx.state.config.set('activeWorktree', name);
    return { data: { worktreePath: path, worktreeBranch: branch, message: '已进入隔离工作树 ' + name } };
  },
});

export const ExitWorktreeSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['action'],
  properties: {
    action: { type: 'string', enum: ['keep', 'remove'], description: 'keep 保留在磁盘；remove 删除工作树与分支' },
    discard_changes: { type: 'boolean', description: 'action=remove 且存在未提交改动时必须为 true' },
  },
};

export const exitWorktreeTool: Tool<JsonSchema> = buildTool({
  name: 'ExitWorktree',
  searchHint: 'exit a worktree session',
  inputSchema: ExitWorktreeSchema,
  isDestructive: (input) => input.action === 'remove',
  description: () => '退出当前 worktree 会话',
  async call(args, ctx) {
    const active = ctx.state.config.get('activeWorktree');
    const name = typeof active === 'string' ? active : '';
    const record = name ? ctx.state.worktrees.get(name) : undefined;
    if (!record) throw new Error('当前不在任何 worktree 会话中');
    const action = String(args.action);
    let discardedFiles = 0;
    let discardedCommits = 0;
    if (action === 'remove') {
      const status = spawnSync('git', ['status', '--porcelain'], { cwd: record.path, encoding: 'utf8', windowsHide: true });
      const dirty = (status.stdout ?? '').trim().split('\n').filter(Boolean).length;
      discardedFiles = dirty;
      if (dirty > 0 && args.discard_changes !== true) {
        throw new Error('worktree 有 ' + dirty + ' 个未提交改动；确认丢弃请传 discard_changes=true');
      }
      const removed = git(ctx, ['worktree', 'remove', '--force', record.path]);
      if (removed.code !== 0) {
        rmSync(record.path, { recursive: true, force: true });
        git(ctx, ['worktree', 'prune']);
      }
      if (record.branch) git(ctx, ['branch', '-D', record.branch]);
      discardedCommits = 0;
    }
    ctx.state.worktrees.delete(name);
    ctx.state.config.delete('activeWorktree');
    return {
      data: {
        action,
        originalCwd: record.originalCwd,
        worktreePath: record.path,
        worktreeBranch: record.branch,
        discardedFiles,
        discardedCommits,
        message: action === 'keep' ? '已退出，工作树保留在 ' + record.path : '已退出并删除工作树',
      },
    };
  },
});