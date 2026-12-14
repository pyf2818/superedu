/** 协议工具的中文名、归组与一句话说明：面板要能说清「这是什么、干什么用」，不能只甩英文名 */
export interface ProtocolMeta {
  /** 面板上显示的中文名（短） */
  label: string;
  /** 归到哪个分区（不要一个工具一个分区） */
  group: string;
  /** 一句话说明：做什么、边界在哪 */
  desc: string;
}

/** 协议能力的分区（键与 catalog 的 group 一致） */
export const PROTOCOL_GROUPS: Record<string, string> = {
  file: '文件读写',
  search: '代码检索',
  exec: '命令执行',
  task: '任务与待办',
  team: '子智能体与协同',
  ask: '人机交互',
  plan: '计划与确认',
  session: '会话与配置',
  worktree: '工作树',
  cron: '定时调度',
  link: '外部集成',
};

export const PROTOCOL_META: Record<string, ProtocolMeta> = {
  // 文件读写
  Read: { label: '读文件', group: 'file', desc: '按行读工作区里的文本、图片或 notebook，可指定起止行' },
  Write: { label: '写文件', group: 'file', desc: '整篇写入文件，会覆盖同名文件' },
  Edit: { label: '改文件', group: 'file', desc: '按原文唯一匹配替换片段，不改其他内容' },
  NotebookEdit: { label: '改 Notebook', group: 'file', desc: '增删改 .ipynb 里的单元格' },
  // 代码检索
  Glob: { label: '按名找文件', group: 'search', desc: '用通配符按文件名/路径找文件，不读内容' },
  Grep: { label: '按内容搜', group: 'search', desc: '在文件内容里按文本或正则搜索，支持只看文件名' },
  // 命令执行
  Bash: { label: '跑 shell 命令', group: 'exec', desc: '在工作区内执行命令，可后台跑再取日志；高风险需确认' },
  PowerShell: { label: '跑 PowerShell', group: 'exec', desc: 'Windows 上以 powershell.exe 执行命令，规则同 shell' },
  REPL: { label: '跑沙箱脚本', group: 'exec', desc: '执行一小段 JavaScript，可串联调用其他工具，无文件与进程权限' },
  Sleep: { label: '等待', group: 'exec', desc: '等指定秒数再继续，用于轮询后台任务或限速重试' },
  // 任务与待办
  TodoWrite: { label: '写待办', group: 'task', desc: '维护本次任务的待办清单与完成状态' },
  TaskCreate: { label: '建任务', group: 'task', desc: '登记一条任务（标题、说明），用于台账与回看' },
  TaskGet: { label: '查任务', group: 'task', desc: '按编号读取一条任务的详情' },
  TaskUpdate: { label: '改任务', group: 'task', desc: '更新任务状态、负责人或备注' },
  TaskList: { label: '列任务', group: 'task', desc: '列出当前任务清单，便于汇总与汇报' },
  TaskOutput: { label: '取任务输出', group: 'task', desc: '读取后台任务/子任务的输出与结果' },
  TaskStop: { label: '停任务', group: 'task', desc: '停止一个正在跑的后台任务或子任务' },
  // 子智能体与协同
  Agent: { label: '派子智能体', group: 'team', desc: '把一段独立工作交给子智能体去做，拿回结论；可后台跑' },
  SendMessage: { label: '给子智能体发消息', group: 'team', desc: '向正在跑的子智能体补充说明或追问' },
  TeamCreate: { label: '组队', group: 'team', desc: '按职责建立一个协作小队（检索/研判/撰写等）' },
  TeamDelete: { label: '解散小队', group: 'team', desc: '结束协作并释放小队成员' },
  SendUserMessage: { label: '给用户留言', group: 'team', desc: '在长任务中途向用户发一条进展或结论' },
  // 人机交互
  AskUserQuestion: { label: '问用户', group: 'ask', desc: '就方向或口径向用户提一道选择题，拿到答复再继续' },
  // 计划与确认
  EnterPlanMode: { label: '先出计划', group: 'plan', desc: '进入计划模式：只调研不动手，先给方案' },
  ExitPlanMode: { label: '交计划待确认', group: 'plan', desc: '提交计划请用户确认后再执行' },
  // 会话与配置
  Config: { label: '读写配置', group: 'session', desc: '读取或修改本次会话的配置项（模型、权限等）' },
  StructuredOutput: { label: '结构化输出', group: 'session', desc: '按给定字段结构输出结论，便于下游程序消费' },
  ToolSearch: { label: '检索工具', group: 'session', desc: '在本机工具池里按关键词找可用动作' },
  Skill: { label: '用技能', group: 'session', desc: '调用已安装的技能（SKILL.md 描述的能力包）' },
  // 工作树
  EnterWorktree: { label: '开工作树', group: 'worktree', desc: '在 git 仓库里建独立工作树，改动不污染主分支' },
  ExitWorktree: { label: '收工作树', group: 'worktree', desc: '退出并清理临时工作树' },
  // 定时调度
  CronCreate: { label: '建定时', group: 'cron', desc: '按 5 段 cron 登记周期任务；一次性任务用 recurring=false' },
  CronDelete: { label: '删定时', group: 'cron', desc: '删除一条定时任务，不再触发' },
  CronList: { label: '列定时', group: 'cron', desc: '列出定时任务与上次执行结果、下次触发时间' },
  RemoteTrigger: { label: '远端触发器', group: 'cron', desc: '管理外部系统的触发器（列表/新建/改/运行），需先接网关' },
  // 外部集成
  WebFetch: { label: '取网页', group: 'link', desc: '抓取指定 URL 的正文；只读取，不提交表单' },
  WebSearch: { label: '搜网页', group: 'link', desc: '按关键词检索公开网页并带回来源链接' },
  ListMcpResourcesTool: { label: '列 MCP 资源', group: 'link', desc: '列出已接入 MCP 服务提供的资源清单' },
  ReadMcpResourceTool: { label: '读 MCP 资源', group: 'link', desc: '读取指定 MCP 资源的内容' },
  LSP: { label: '语义查询', group: 'link', desc: '做定义跳转、引用查找等语义查询，需先接 LSP 服务' },
  'mcp__server__tool': { label: '外部系统动作', group: 'link', desc: '由接入的 MCP 服务自描述的工具，按服务方声明执行' },
  'mcp__server__authenticate': { label: '外部系统授权', group: 'link', desc: '获取 MCP 服务的授权地址，完成后再调用其工具' },
};

/** mcp__<server>__<tool> 是动态名：按前缀给出统一说明，不让面板出现裸英文 */
export function protocolMetaOf(name: string): ProtocolMeta | undefined {
  const fixed = PROTOCOL_META[name];
  if (fixed) return fixed;
  if (!name.startsWith('mcp__')) return undefined;
  if (name.endsWith('__authenticate')) return PROTOCOL_META['mcp__server__authenticate'];
  return PROTOCOL_META['mcp__server__tool'];
}