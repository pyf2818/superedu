/** MCP 与 LSP：外部能力接入点。mcp__<server>__<tool> 命名与源码一致；没有接线就明确失败 */
import type { JsonSchema, Tool } from '../types.ts';
import { buildTool } from '../types.ts';

export function buildMcpToolName(server: string, tool: string): string {
  return 'mcp__' + server + '__' + tool;
}

export const ListMcpResourcesSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    server: { type: 'string', description: '只看这个 server 的资源（可选）' },
  },
};

export const listMcpResourcesTool: Tool<JsonSchema> = buildTool({
  name: 'ListMcpResourcesTool',
  searchHint: 'list resources from connected MCP servers',
  inputSchema: ListMcpResourcesSchema,
  shouldDefer: true,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  description: () => '列出已连接 MCP server 提供的资源',
  async call(args, ctx) {
    if (!ctx.deps.mcp) throw new Error('MCP 客户端未接线：请注入 deps.mcp');
    const server = typeof args.server === 'string' ? args.server : undefined;
    return { data: await ctx.deps.mcp.listResources(server) };
  },
  toAutoClassifierInput(input) {
    return String(input.server ?? '');
  },
});

export const ReadMcpResourceSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['server', 'uri'],
  properties: {
    server: { type: 'string', description: 'MCP server 名' },
    uri: { type: 'string', description: '资源 URI' },
  },
};

export const readMcpResourceTool: Tool<JsonSchema> = buildTool({
  name: 'ReadMcpResourceTool',
  searchHint: 'read a specific MCP resource by URI',
  inputSchema: ReadMcpResourceSchema,
  shouldDefer: true,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  description: () => '按 URI 读取 MCP 资源内容',
  async call(args, ctx) {
    if (!ctx.deps.mcp) throw new Error('MCP 客户端未接线：请注入 deps.mcp');
    const contents = await ctx.deps.mcp.readResource(String(args.server), String(args.uri));
    return { data: { contents } };
  },
  toAutoClassifierInput(input) {
    return String(input.server ?? '') + ' ' + String(input.uri ?? '');
  },
});

/** 动态 MCP 工具：server + 工具名 + 该工具的输入 schema，全部来自 MCP server 自描述 */
export function createMcpTool(server: string, toolName: string, schema: JsonSchema, description: string): Tool<JsonSchema> {
  return buildTool({
    name: buildMcpToolName(server, toolName),
    isMcp: true,
    searchHint: 'mcp ' + server + ' ' + toolName,
    inputSchema: schema,
    description: () => description,
    async call(args, ctx) {
      if (!ctx.deps.mcp) throw new Error('MCP 客户端未接线：请注入 deps.mcp');
      return { data: await ctx.deps.mcp.callTool(server, toolName, args) };
    },
    async checkPermissions() {
      return { behavior: 'passthrough', message: 'MCP 工具需要权限层裁决' };
    },
  });
}

/** 未授权 server 的占位工具：调用它返回授权地址，授权完成后真实工具会自动替换 */
export function createMcpAuthTool(server: string): Tool<JsonSchema> {
  return buildTool({
    name: buildMcpToolName(server, 'authenticate'),
    isMcp: true,
    searchHint: 'start MCP oauth for ' + server,
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    isReadOnly: () => false,
    description: () => 'MCP server ' + server + ' 需要授权，调用本工具开始 OAuth',
    async call(_args, ctx) {
      const url = await ctx.deps.mcp?.authUrl?.(server);
      if (!url) return { data: { status: 'unsupported', message: '该 server 不支持 OAuth 或未接线' } };
      return { data: { status: 'auth_url', message: '请在浏览器完成授权：' + url, authUrl: url } };
    },
  });
}

export const LspSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['operation', 'filePath', 'line', 'character'],
  properties: {
    operation: {
      type: 'string',
      enum: ['goToDefinition', 'findReferences', 'hover', 'documentSymbol', 'workspaceSymbol', 'goToImplementation', 'prepareCallHierarchy', 'incomingCalls', 'outgoingCalls'],
      description: 'LSP 操作',
    },
    filePath: { type: 'string', description: '文件路径' },
    line: { type: 'integer', minimum: 1, description: '行号（1 起）' },
    character: { type: 'integer', minimum: 1, description: '列号（1 起）' },
  },
};

export const lspTool: Tool<JsonSchema> = buildTool({
  name: 'LSP',
  searchHint: 'code intelligence: definitions, references, symbols, hover',
  inputSchema: LspSchema,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  description: () => '用语言服务查询定义、引用、符号与悬停信息',
  async prompt() {
    return '需要注入 deps.lsp（真实语言服务）；未注入时明确失败，不要用文本搜索冒充语义查询。';
  },
  async call(args, ctx) {
    if (!ctx.deps.lsp) throw new Error('LSP 客户端未接线：请注入 deps.lsp');
    const out = await ctx.deps.lsp.request(String(args.operation), String(args.filePath), Number(args.line), Number(args.character));
    return {
      data: {
        operation: args.operation,
        result: out.text,
        filePath: args.filePath,
        resultCount: out.resultCount,
        fileCount: out.fileCount,
      },
    };
  },
});