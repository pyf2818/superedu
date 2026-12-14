/** Write / Edit / NotebookEdit：写文件三件套。破坏性标记只给真正不可逆的（覆盖已有文件、删除 cell） */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname } from 'node:path';
import type { JsonSchema, Tool } from '../types.ts';
import { buildTool } from '../types.ts';
import { relPath, resolveInside } from '../state.ts';

export const WriteSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['file_path', 'content'],
  properties: {
    file_path: { type: 'string', description: '要写入的文件绝对路径（或工作区相对路径）' },
    content: { type: 'string', description: '写入内容' },
  },
};

export const writeTool: Tool<JsonSchema> = buildTool({
  name: 'Write',
  searchHint: 'create or overwrite files',
  inputSchema: WriteSchema,
  strict: true,
  isDestructive: () => true,
  description: () => '写入文件（不存在则创建，存在则整体覆盖）',
  async prompt() {
    return '覆盖已有文件属于不可逆操作。只想改动局部请用 Edit。';
  },
  async call(args, ctx) {
    const abs = resolveInside(ctx.workspaceRoot, String(args.file_path));
    const content = String(args.content);
    const exists = existsSync(abs);
    const original = exists ? readFileSync(abs, 'utf8') : null;
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, 'utf8');
    return {
      data: {
        type: exists ? 'update' : 'create',
        filePath: relPath(ctx.workspaceRoot, abs),
        content,
        structuredPatch: [],
        originalFile: original,
        bytes: Buffer.byteLength(content, 'utf8'),
      },
    };
  },
  getToolUseSummary(input) {
    return typeof input.file_path === 'string' ? 'Writing ' + input.file_path : null;
  },
});

export const EditSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['file_path', 'old_string', 'new_string'],
  properties: {
    file_path: { type: 'string', description: '要修改的文件路径' },
    old_string: { type: 'string', description: '被替换的原文片段（默认要求唯一命中）' },
    new_string: { type: 'string', description: '替换后的内容，必须与 old_string 不同' },
    replace_all: { type: 'boolean', default: false, description: '替换全部命中（默认只允许唯一命中）' },
  },
};

export const editTool: Tool<JsonSchema> = buildTool({
  name: 'Edit',
  searchHint: 'modify file contents in place',
  inputSchema: EditSchema,
  isDestructive: () => true,
  description: () => '按原文片段就地替换文件内容',
  async prompt() {
    return '优先给出足够长的唯一片段。命中 0 处或多处都会失败并要求更精确的片段，避免误改。';
  },
  async validateInput(args) {
    if (String(args.old_string ?? '') === String(args.new_string ?? '')) {
      return { result: false, message: 'new_string 必须与 old_string 不同', errorCode: 400 };
    }
    return { result: true };
  },
  async call(args, ctx) {
    const abs = resolveInside(ctx.workspaceRoot, String(args.file_path));
    if (!existsSync(abs)) throw new Error('文件不存在：' + relPath(ctx.workspaceRoot, abs));
    const before = readFileSync(abs, 'utf8');
    const oldStr = String(args.old_string);
    const newStr = String(args.new_string);
    const hits = oldStr ? before.split(oldStr).length - 1 : 0;
    if (hits === 0) throw new Error('未找到待替换片段，文件未改动');
    if (hits > 1 && args.replace_all !== true) throw new Error('片段命中 ' + hits + ' 处，请加长片段或显式 replace_all');
    const after = args.replace_all === true ? before.split(oldStr).join(newStr) : before.replace(oldStr, newStr);
    writeFileSync(abs, after, 'utf8');
    return {
      data: {
        filePath: relPath(ctx.workspaceRoot, abs),
        replacements: args.replace_all === true ? hits : 1,
        deltaChars: after.length - before.length,
      },
    };
  },
  getToolUseSummary(input) {
    return typeof input.file_path === 'string' ? 'Editing ' + input.file_path : null;
  },
});

interface NotebookCell {
  id?: string;
  cell_type: string;
  source: string | string[];
  metadata?: Record<string, unknown>;
  outputs?: unknown[];
  execution_count?: number | null;
}

export const NotebookEditSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['notebook_path', 'new_source'],
  properties: {
    notebook_path: { type: 'string', description: 'notebook 文件路径（.ipynb）' },
    cell_id: { type: 'string', description: '目标 cell 的 id；插入时插到该 cell 之后' },
    new_source: { type: 'string', description: 'cell 新源码' },
    cell_type: { type: 'string', enum: ['code', 'markdown'], description: 'cell 类型，插入时必填' },
    edit_mode: { type: 'string', enum: ['replace', 'insert', 'delete'], default: 'replace', description: '编辑方式' },
  },
};

export const notebookEditTool: Tool<JsonSchema> = buildTool({
  name: 'NotebookEdit',
  searchHint: 'edit jupyter notebook cells',
  inputSchema: NotebookEditSchema,
  isDestructive: () => true,
  description: () => '编辑 Jupyter notebook（.ipynb）的 cell',
  async prompt() {
    return 'replace 改指定 cell，insert 在其后插入，delete 删除。cell_id 缺省时 insert 插到开头。';
  },
  async call(args, ctx) {
    const abs = resolveInside(ctx.workspaceRoot, String(args.notebook_path));
    if (extname(abs).toLowerCase() !== '.ipynb') throw new Error('只接受 .ipynb 文件');
    const nb = JSON.parse(readFileSync(abs, 'utf8')) as { cells: NotebookCell[]; metadata?: { language_info?: { name?: string } } };
    const cells = nb.cells ?? [];
    const mode = String(args.edit_mode ?? 'replace');
    const newSource = String(args.new_source);
    const cellId = typeof args.cell_id === 'string' ? args.cell_id : '';
    const index = cellId ? cells.findIndex((c, i) => (c.id ?? String(i)) === cellId) : -1;
    if (mode !== 'insert' && index < 0) throw new Error('未找到 cell：' + (cellId || '(空)'));
    let edited: NotebookCell;
    if (mode === 'delete') {
      edited = cells[index] as NotebookCell;
      cells.splice(index, 1);
    } else if (mode === 'insert') {
      const type = String(args.cell_type ?? 'code');
      edited = { id: 'cell-' + (cells.length + 1), cell_type: type, source: newSource, metadata: {} };
      if (type === 'code') edited.outputs = [];
      cells.splice(index + 1, 0, edited);
    } else {
      edited = cells[index] as NotebookCell;
      edited.source = newSource;
      if (args.cell_type) edited.cell_type = String(args.cell_type);
      if (edited.cell_type === 'code') edited.outputs = [];
    }
    writeFileSync(abs, JSON.stringify(nb, null, 2), 'utf8');
    return {
      data: {
        new_source: newSource,
        cell_id: edited.id,
        cell_type: edited.cell_type,
        language: nb.metadata?.language_info?.name ?? 'python',
        edit_mode: mode,
        notebook_path: relPath(ctx.workspaceRoot, abs),
        cellCount: cells.length,
      },
    };
  },
});