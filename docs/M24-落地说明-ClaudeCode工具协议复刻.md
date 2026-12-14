# M24 落地说明 — Claude Code 工具协议与内核能力复刻

> 源码基准：`D:\AI_DataWhale\Github-nice\leaked-original-claude-code`（单仓库，`main.tsx` 808KB、`query.ts` 70KB、`QueryEngine.ts` 48KB、`Tool.ts` 30KB）。
> 复刻口径：**只复刻「能力内核 + 工具协议」**，不复刻终端渲染层、商业化、遥测与云端基础设施。
> 代码落点：`agent-runtime/src/protocol/`（13 个源文件，全部 ≤300 行 / ≤12KB）。
> 验收命令：`npm run test:cc-tools`（243 项断言全部通过）。

## 一、为什么先看协议，而不是先抄循环

源码里最稳的不是循环，而是**工具协议**：`Tool.ts` 定义了 `buildTool`，把「工具必须提供什么」写成契约，
并用一组 fail-closed 默认值兜底——并发不安全、非只读、权限交统一层裁决。任何一个新能力，只要没显式声明，
都按最保守的假设处理。这套设计让 60+ 工具共享同一条执行/审批/渲染管线，循环层因此可以很薄。

所以本次复刻的顺序是：**协议 → 工具 → 注册表 → 与既有内核适配**，而不是重写主循环。

## 二、内核能力清单（按源码证据分 8 层）

| 层 | 能力 | 源码证据 | 本仓落点 |
| --- | --- | --- | --- |
| 1 协议层 | 工具契约、默认值、别名解析、结果上限、延迟加载标记 | `Tool.ts`（buildTool / TOOL_DEFAULTS / toolMatchesName） | `protocol/types.ts`、`protocol/tool-space.ts` |
| 2 校验层 | 入参 schema 校验与「说清哪个字段错」 | `utils/lazySchema.ts` + 各工具 `inputSchema` | `protocol/schema.ts`（JSON Schema 子集） |
| 3 执行层 | 42 个工具的真实实现 | `tools/<Name>Tool/*` | `protocol/tools/*.ts` |
| 4 注册层 | 内置工具装配、deny 规则过滤、MCP 合并去重、ToolSearch | `tools.ts`（getAllBaseTools / filterToolsByDenyRules / assembleToolPool） | `protocol/index.ts` |
| 5 会话层 | Todo、任务台账、计划文件、配置、团队、定时任务、工作树 | `utils/todo`、`tasks/`、`utils/plans.ts`、`utils/cronTasks.ts` | `protocol/state.ts` |
| 6 协作层 | 子智能体委派、团队通信、面向用户输出 | `AgentTool/runAgent.ts`、`TeamCreateTool`、`SendMessageTool`、`BriefTool` | `protocol/tools/task-runtime.ts`、`collab.ts` |
| 7 扩展层 | 技能、MCP 资源与鉴权、LSP、远端触发器 | `skills/loadSkillsDir.ts`、`MCPTool`、`LSPTool`、`RemoteTriggerTool` | `protocol/tools/mcp.ts`、`schedule.ts` |
| 8 上下文层 | 自动压缩、token 估算、多级记忆、会话恢复 | `services/compact/`、`utils/tokenEstimation.ts`、`services/SessionMemory/`、`utils/sessionRestore.ts` | 本仓已有 `memory/`、`core/checkpoint.ts`，本轮不并入 |

上下文层与安全层（`permissions/`、`classifierApprovals`、`sandbox`）本仓已有对应实现（`policy/approval.ts`、`policy/sandbox.ts`、`policy/levels.ts`），本轮只补齐工具侧的分级登记，不重造。

## 三、42 个工具逐条对齐

| 工具 | 源码目录 | 输入协议要点 | 本仓实现 |
| --- | --- | --- | --- |
| Read | FileReadTool | `file_path*`、offset、limit、pages；文本/图片/notebook/PDF 分支 | 文本+图片 base64+notebook，PDF 如实不支持 |
| Write | FileWriteTool | `file_path*`、`content*` | 真实落盘，只写工作区内 |
| Edit | FileEditTool | `file_path*`、`old_string*`、`new_string*`、replace_all | 唯一匹配才改，多处匹配拒绝 |
| Glob | GlobTool | `pattern*`、path | 自实现 `**`/`*`/`?` 匹配，含 truncated |
| Grep | GrepTool | `pattern*`、output_mode、-A/-B/-C、-n、-i、type、head_limit | 三种输出模式 + 上下文行 |
| NotebookEdit | NotebookEditTool | `notebook_path*`、cell_id、new_source*、edit_mode | 真实读写 ipynb |
| Bash | BashTool | `command*`、timeout、description、run_in_background、dangerouslyDisableSandbox | 真实子进程，超限输出落盘并回报路径 |
| PowerShell | PowerShellTool | 同 Bash | `powershell -NoProfile -Command` |
| Sleep | SleepTool（源码仅剩 prompt/constants） | 秒级等待 | `seconds`，上限保护 |
| REPL | REPLTool（源码仅剩 primitiveTools） | 执行脚本并可回调工具 | `node:vm` + `tools.call` 桥 |
| WebFetch | WebFetchTool | `url*`、`prompt*` | 抓取+去脚本正文，返回 bytes/code/durationMs |
| WebSearch | WebSearchTool | `query*`、allowed/blocked_domains | 注入 `deps.search` 或 `SUPEREDU_SEARCH_URL`，未配置明确失败 |
| TodoWrite | TodoWriteTool | `todos*`（content/status/activeForm） | 会话清单 + 全完成清空 + 验证提醒 |
| TaskCreate | TaskCreateTool | `subject*`、`description*`、activeForm、metadata | 任务台账 |
| TaskGet | TaskGetTool | `taskId*` | 读任务 |
| TaskUpdate | TaskUpdateTool | `taskId*`、状态含 `deleted`、依赖增删 | 改任务/删除 |
| TaskList | TaskListTool | 无参 | 列表 |
| TaskOutput | TaskOutputTool | `task_id*`、block、timeout（≤600s） | 轮询到终态，返回 success/timeout/not_ready |
| TaskStop | TaskStopTool | `task_id`/`shell_id` | 真实 kill（含 PID） |
| Agent | AgentTool | `description*`、`prompt*`、subagent_type、model、isolation、cwd、team_name | 注入 `deps.runSubagent`，返回 agentId/status/result |
| Skill | SkillTool | `skill*`、args | 从 `deps.skills` 命中，返回 inline 定义 |
| SendMessage | SendMessageTool | `to*`、message*、summary；`*` 广播 | 团队内路由校验 |
| TeamCreate | TeamCreateTool | `team_name*`、description、agent_type | 团队文件落盘 |
| TeamDelete | TeamDeleteTool | 无参 | 解散当前团队 |
| SendUserMessage | BriefTool（别名 Brief） | `message*`、attachments、status | 面向用户的正式输出通道 |
| AskUserQuestion | AskUserQuestionTool | 1–4 问，每题 2–4 选项，题/选项唯一性校验 | 注入 `deps.ask`，无通道则失败 |
| EnterPlanMode | EnterPlanModeTool | 无参 | 切 plan 模式，写操作被门禁拦 |
| ExitPlanMode | ExitPlanModeTool | allowedPrompts | 读计划文件，无计划文件明确报错 |
| Config | ConfigTool | `setting*`、value | 读写 `.agent/config.json` |
| StructuredOutput | SyntheticOutputTool | 任意结构化 JSON | 记录并回传 JSON 字符串 |
| ToolSearch | ToolSearchTool | `query*`、max_results；支持 `select:<name>` | 打分检索延迟加载工具 |
| EnterWorktree | EnterWorktreeTool | name | 真实 `git worktree add` |
| ExitWorktree | ExitWorktreeTool | `action*`（keep/remove）、discard_changes | 脏工作树需显式丢弃 |
| CronCreate | ScheduleCronTool | `cron*`、`prompt*`、recurring、durable | 真实 5 段 cron 解析算下次触发 |
| CronDelete | ScheduleCronTool | `id*` | 删除（含落盘项） |
| CronList | ScheduleCronTool | 无参 | 列表 |
| RemoteTrigger | RemoteTriggerTool | `action*`（list/get/create/update/run） | 打到 `deps.triggers.baseUrl` |
| ListMcpResourcesTool | ListMcpResourcesTool | server | 注入 `deps.mcp.listResources` |
| ReadMcpResourceTool | ReadMcpResourceTool | `server*`、`uri*` | 注入 `deps.mcp.readResource` |
| LSP | LSPTool | `operation*`、`filePath*`、line、character | 注入 `deps.lsp`，不伪造语义查询 |
| mcp__&lt;server&gt;__&lt;tool&gt; | MCPTool | 由 server 自描述 | `createMcpTool()` + 动态注册 |
| mcp__&lt;server&gt;__authenticate | McpAuthTool | 无参 | `createMcpAuthTool()` 取授权地址 |

## 四、与本仓内核的接线方式

```ts
// 1) 不再靠环境变量总开关：协议工具始终注册，进哪个 Agent 由 tools/profiles.ts 决定
//    教学 / 办公 / 竞赛 / 学习 各拿自己那份（见第十节）

// 2) 代码内按需装载
import { getTools, createProtocolContext, runProtocolTool, protocolSpecs, registerProtocolTools } from './protocol/index.ts';
const ctx = createProtocolContext({ workspaceRoot, deps });   // deps 可注入子智能体/技能/MCP/LSP/提问/检索/触发器
const visible = getTools({ mode: 'default', denyTools: ['mcp__files__*'] });
const specs = protocolSpecs(deps);                            // 转成旧内核 ToolSpec（名字与参数保持不变）
```

- **统一执行入口**：`runProtocolTool` 一律走「schema 校验 → 自定义 validate → 权限裁决 → call」，
  失败抛 `ProtocolToolError`（`unknown_tool` / `invalid_input` / `denied` / `needs_approval` / `call_failed`），不返回伪造成功。
- **动态工具**：MCP 自描述出来的工具用 `registerProtocolTools` 登记，同样受 deny 规则与权限层约束。
- **风险分级**：42 个工具已在 `policy/levels.ts` 登记（Read/Grep/Glob/WebFetch/TaskList… 为 L0，Write/Edit/Cron 为 L2，Bash/PowerShell/REPL/Agent/RemoteTrigger 为 L3），
  未登记工具仍按 L3 兜底，符合 D1 纪律。

## 五、自测覆盖（`npm run test:cc-tools`，243 项）

| 组 | 覆盖内容 |
| --- | --- |
| 协议契约 | 42 个工具数量/名字/别名、schema 必备字段、只读/并发/破坏标记、descriptor 条目数 |
| 文件类 | Write→Read 闭环、offset/limit、Edit 唯一匹配与 replace_all、Glob、Grep 三模式、NotebookEdit |
| 命令类 | Bash 真实执行与缺参拒绝、PowerShell 通道、后台任务→TaskOutput→TaskStop、Sleep、REPL 求值 |
| 任务与协同 | TodoWrite、TaskCreate/Get/Update/List、Agent 委派、Skill 命中、Team 建/散、SendMessage、SendUserMessage |
| 交互与自省 | AskUserQuestion、Enter/ExitPlanMode、Config 读写、StructuredOutput、ToolSearch 两种检索 |
| 外部与定时 | WebFetch（本地 HTTP 真实抓取）、WebSearch（注入通道）、Cron 建/列/删与下次触发计算、RemoteTrigger |
| MCP 与 LSP | 资源列举/读取、MCP 工具转发、McpAuth 授权地址、LSP 查询 |
| 工作树 | 临时 git 仓库内 EnterWorktree 创建、ExitWorktree 删除 |
| 内核适配 | deny 规则过滤、工具池去重、42 个 ToolSpec 生成、ToolSpec 在真实 ToolContext 下执行成功 |

## 六、按应用场景分类（能力 → 场景）

| 场景 | 典型任务 | 主用工具 | 需要的注入/前置 |
| --- | --- | --- | --- |
| S1 代码阅读与重构 | 定位实现、批量改名、跨文件一致性 | Read/Glob/Grep/Edit/Write/NotebookEdit、EnterWorktree | 无（工作树需 git 仓库） |
| S2 文档与课件生产 | 生成/改写文稿、批量导出 | Read/Write/Edit/SendUserMessage | 无；导出走既有 `office.*` 工具 |
| S3 研究与事实核实 | 找来源、取原文、留下引用 | WebSearch/WebFetch/StructuredOutput | `deps.search` 或 `SUPEREDU_SEARCH_URL` |
| S4 教学评测与批改 | 多文件比对、打分、输出结论 | Glob/Grep/Read/StructuredOutput/AskUserQuestion | 无 |
| S5 数据处理与核对 | 读表、抽样核对、写回结果 | Read/Write/Grep/Bash（配合 `sheet.*`） | 无 |
| S6 系统运维与批处理 | 跑命令、看日志、清理 | Bash/PowerShell/REPL/TaskOutput/TaskStop | 需 L3 审批门 |
| S7 长任务与多智能体 | 拆分并行子任务、汇总 | Agent/SendMessage/TeamCreate/Task*/TodoWrite | `deps.runSubagent` |
| S8 定时巡检与值守 | 周期任务、后台等待 | CronCreate/CronList/CronDelete/Sleep/TaskOutput | 真实调度器消费 `CronList` |
| S9 方案确认与澄清 | 先出计划再动手、多选题收敛 | EnterPlanMode/ExitPlanMode/AskUserQuestion | `deps.ask` |
| S10 外部系统集成 | 调企业系统、查语义信息 | `mcp__*`/ListMcpResourcesTool/ReadMcpResourceTool/LSP/RemoteTrigger | `deps.mcp`/`deps.lsp`/`deps.triggers` |
| S11 平台治理与审计 | 限制危险工具、按角色授权 | deny 规则 + `policy/levels.ts` + `runProtocolTool` 权限裁决 | 无 |

组合建议：

- **只读优先**：S1/S3/S4/S5 先只给 L0 工具，写操作再按需放开——与源码「先读后写、写要审批」一致。
- **不可逆动作集中**：S6/S8/S10 的 L3 工具统一走 approval gate，`bypass` 模式只用于沙箱内自测。
- **长任务分层**：S7 用 TodoWrite 做进度、Task* 做台账、Agent 做并行，避免主线程被单点阻塞。

## 七、Agent 与 Cron 的真实接线（本轮补齐）

上一轮留下两个「可接线但未接线」的口子，本轮补成开箱可用：

```ts
import { createRuntime } from './agent-runtime/src/index.ts';
import { createProtocolContext, createProtocolWiring } from './agent-runtime/src/protocol/index.ts';

const runtime = createRuntime({ workspaceRoot, env: process.env });
const ctx = createProtocolContext({ workspaceRoot, deps: {} });

// 一行装配：Agent → 任务内核、Cron → 调度器
const wiring = createProtocolWiring(ctx, {
  runtime,
  subagentInput: () => ({ platform: 'teaching', intent: 'teaching', sandbox: 'workspace-write', user, kbBaseIds: [] }),
  cronInput: () => ({ platform: 'teaching', intent: 'teaching', sandbox: 'read-only', user, kbBaseIds: [] }),
  pollMs: 500,
  timeoutMs: 10 * 60_000,
});
ctx.deps.runSubagent = wiring.deps.runSubagent;   // Agent 工具立刻可用
wiring.scheduler.start();                          // 进程退出前 wiring.scheduler.stop()
```

落地要点：

| 能力 | 行为 |
| --- | --- |
| `createProtocolWiring` | 一次给出 `deps.runSubagent` 与 `scheduler`，调用方只管 `start()/stop()` |
| `createRuntimeSubagentRunner` | `Agent` 的 description/prompt 转成 `TaskInput` 提交；轮询到 `completed/failed/cancelled`；产物名并入结论；超时返回「超时未完成（当前状态：X）」而不是伪造成功 |
| `background: true` | 立即返回 `async_launched`，结果用 `TaskOutput` / `TaskStop` 取与停 |
| `createRuntimeCronRunner` | 定时 prompt 就是一次真实任务，`ok` 取决于终态 |
| `createCronScheduler` | 到期才跑；`recurring` 跑完重算 `nextRunAt`，一次性跑完从内存与 `scheduled_tasks.json` 双删；失败记账（`lastStatus=failed`）且不丢任务；`maxPerTick` 防补跑打爆；定时器 `unref` 不钉住进程 |
| 可观测 | 每条执行记录进 `ctx.state.cronRuns` 与 `scheduler.history()`，`CronList` 能回看 `lastRunAt/lastStatus/runs` |

自测：`npm run test:cc-bridge`（29 项，覆盖 completed / async_launched / 超时 / 失败透传 / 到期执行 / 重算 / 双删 / 失败保留 / start-stop / 一行装配）。

## 八、未复刻与已知限制（如实记录）

1. **交互层不复刻**：`ink/`、`vim/`、`keybindings/`、`voice/`、`components/`、`screens/` 属终端 UI，与本仓 Vue 前端重复。
2. **商业与实验特性不复刻**：计费与限额（`cost-tracker.ts`、`claudeAiLimits`）、GrowthBook 特性开关、`KAIROS`/`Workflow`/`Snip` 等未公开特性。
3. **源码残缺项**：`SleepTool/` 只剩 `prompt.ts`、`constants.ts`；`REPLTool/` 只剩 `primitiveTools.ts` 与常量。两者参数按语义补齐，已在第三节标注。
4. **需真实后端**：WebSearch、MCP、LSP、RemoteTrigger 在未注入依赖时**明确失败**并给出接线提示，不返回假结果；Agent 与 Cron 已可通过 `bridges.ts` 接到真实 Runtime（见第七节）。
5. **PDF 读取**：Read 对 `.pdf` 不做版面解析，返回不支持提示；PDF 能力继续走本仓 `office.read`/`pdf-text.ts`。
6. **上下文压缩**：源码 `services/compact/` 的分层压缩策略本轮未并入，本仓沿用既有 checkpoint + 记忆机制。

## 九、协议工具：每个 Agent 必备，差异只在推荐顺序（不新增导航）

同一份内核、同一套完整工具。**后台能力是必备底座**——读写、检索、脚本、定时、子任务四个 Agent 一个不少；
不同 Agent 的差别只体现在默认把哪些工具排在前面（focus）与说明文案上，不做能力裁剪。详见 `docs/M28-落地说明-后台能力必备与Agent推荐.md`。

| Agent | 主要任务 | 工具集 | 默认推荐（排最前） |
| --- | --- | --- | --- |
| 教学 `/teaching` | 备课、课件、练习与讲评 | 全套（与 `specs()` 一致） | Read/Grep/Glob/WebSearch/WebFetch/Write/Edit/TodoWrite/CronCreate/TaskCreate/Agent |
| 办公 `/office` | 公文、表格、会议纪要、待办 | 全套 | Read/Write/Edit/Grep/Bash/Glob/TodoWrite/CronCreate/TaskCreate/Agent |
| 竞赛 `/competition` | 选题、检索实证、方案与代码 | 全套 | WebSearch/WebFetch/Read/Grep/Bash/Write/Edit/TaskCreate/TaskOutput/Agent |
| 学习（学生端） | 答疑、练习、可视化理解 | 全套 | Read/Grep/Glob/WebSearch/WebFetch/Write/TodoWrite |

落地方式：

- 分工表：`agent-runtime/src/tools/profiles.ts`（`AGENT_PROFILES` + `MANDATORY_NOTE`），`applyProfile` **只排序不增删**，`missingMandatory` 校验"一个不少"；
- 注册表：`createToolRegistry().specs(platform)`——不传平台返回原顺序全集，传平台返回按 focus 排序的全集；
- 内核：`core/loop.ts`、`core/kernel-pi.ts` 都用 `input.platform` 取清单，模型先看到本任务更常用的工具；
- 能力面板：`GET /api/v1/meta/capabilities?platform=office`（非法平台 400 `bad_platform`），条数与全集一致，说明文案点明"后台能力是必备的"；
- 安全边界不变：危险动作仍由风险级（`policy/levels.ts`）+ 审批门 + 沙箱拦，不靠按 Agent 砍工具；
- 自测：`node tools/agent-profiles-test.mjs`（36 项：四 Agent 工具集合与全集一致、逐条点名关键能力、推荐顺序各不同、Runtime 目录条数一致、导航未新增入口）。
- 可读性：每个工具在面板上显示「中文名 + 英文名 + 风险级 + 一句话说明」，42 个协议工具的中文名/分区/说明在 `tools/protocol-meta.ts` 统一登记（见 M25 第 5.1 节）。

## 十、变更文件

- 新增：`agent-runtime/src/protocol/{types,schema,state,tool-space,index,cron-core,scheduler,bridges}.ts`、`protocol/tools/{file-read,file-write,grep,shell,web,tasks,task-runtime,collab,interaction,workspace,schedule,mcp}.ts`
- 新增：`agent-runtime/src/tools/profiles.ts`（必备底座 + 推荐顺序）、`agent-runtime/src/runtime-api.ts`（Runtime 契约，index 瘦身）
- 新增：`tools/cc-protocol-test.mjs`、`tools/cc-bridge-test.mjs`、`tools/agent-profiles-test.mjs`、`docs/M28-落地说明-后台能力必备与Agent推荐.md`
- 修改：`agent-runtime/src/tools/registry.ts`（`specs(platform)` 只排序不增删，不再用环境变量开关）、`agent-runtime/src/core/loop.ts` 与 `core/kernel-pi.ts`（按 `input.platform` 取清单）、`agent-runtime/src/index.ts`（`tools/catalog/catalogGroups` 接 platform）、`services/api/src/routes/meta.ts`（能力目录按 platform 给说明，条数一致）、`packages/ui/src/agent/useCapabilityCatalog.ts`（支持换 Agent 重取）、`packages/sdk/src/types.ts`（能力目录带 platform/profile）、三端 6 个视图与 2 个 api-client、`agent-runtime/src/policy/levels.ts`（42 个工具风险分级）、`package.json`（`test:cc-tools` / `test:cc-bridge` / `test:cc` / `test:profiles`）