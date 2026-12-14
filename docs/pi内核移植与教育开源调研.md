# pi 内核移植 + 教育类开源项目调研

> 两件事合一篇：① 你要的**教育类**开源项目清单（上一轮只给了 agent 框架，是我漏了）；② **pi（earendil-works/pi，原 badlogic/pi-mono）** 源码精读与移植落地记录。
> 口径：pi 的结论来自 **npm 官方发布包里的源码**（`dist/*.js.map` 的 `sourcesContent` 就是原始 TS，逐段可对）；教育类项目来自公开资料，**未能逐个 clone 验证**（见文末网络限制说明）。

---

## 一、教育类开源项目（按用途分类）

| 类别 | 项目 | 语言/许可 | 可借鉴点 |
| --- | --- | --- | --- |
| **教学平台 / LMS** | `openedx/edx-platform` | Python / AGPL | 课程大纲与作业引擎的成熟做法，但极重，工程复杂度不适合小团队照搬 |
| | `moodle/moodle` | PHP / GPL | 活动插件模型、成绩册（gradebook）抽象，是"教学单据"最完整的参考 |
| | `instructure/canvas-lms` | Ruby / AGPL | 权限与多租户模型、作业提交与批注流 |
| | `frappe/lms` | Python / GPL | 与 ERP 同栈的轻量 LMS，课程+LMS 一体，部署简单 |
| | `LearnHouse` | TS / AGPL-3.0 | 一句话自建 AI 学校；内嵌 AI 助教、30+ 语言实时代码执行、协作白板 |
| | `classroomio/classroomio` | TS / AGPL | 现代前端体验、课程与学员管理简洁 |
| | **`SmartKBS`**（面向中小学） | Python+React / 未标明 | **最贴近我们形态**：备课、题库、组卷、在线考试、主观题 AI 批改 + 人工改判、学情分析、本地离线部署、关键词+向量混合检索、SSE/WebSocket |
| | `学之思 xzs`（mindskip） | Java / 商业限制需核对 | 国内考试/题库系统的经典实现，题目类型与判分规则细 |
| | `PlayEdu` | Java | 国内视频课程点播 + 学员管理，适合做课程主数据参考 |
| **互动课堂 / 多智能体课堂** | `THU-MAIC/OpenMAIC` | TS / MIT | 一个知识点→整堂互动课：AI 老师讲解 + 白板 + 仿真实验 + 随堂测 + 多角色讨论 + 导出视频；**一键成课的流水线编排**值得学 |
| | `epitome-AISS/AgentSchool` | — | 学生端/教师端双门户的课堂模拟 |
| **AI 助教 / 个性化辅导** | `HKUDS/DeepTutor` | Python / Apache-2.0 | 三智能体（解题辅导/出题/调度）+ 长期学习者记忆 + 错题与间隔重复，**记忆与错题闭环**可直接对照我们的练习模块 |
| | `Ebimsv/AITutorAgent` | Python / LangGraph | 学习进度与对话全量存储，多轮结构化教程 |
| | `gsaini/educational-tutor-ai` | Python | 苏格拉底式提问 + 学情评估 + 课程规划 + 错题归因四智能体分工 |
| **教师备课 / 教研** | `Zc0812/EduPlanner` | Python | 教案优化/课堂评估/试题分析三体对抗，**带五维教案质量自动评估**——我们的产物校验可以借鉴这套评分维度 |
| | `Schlaflied/Plot-Ark` | — | 五节点 A2A 流水线（行为分析→风险预警→课程优化→班级对比→内容生成），xAPI 行为采集 |
| **K12 自适应** | `sits2026/aiagent-edu` | — | 贝叶斯知识追踪（BKT）+ 错因解析 + 多模态反馈 |
| **教育 Agent 基座** | `wangluoran/Eduagent`、`E-GPT` | — | 把学习者认知建模（BKT）做进框架底层，而不是当业务插件 |
| **内容生成 / 可视化教学** | `andrewalumkal/VisualLearning.Skill` | MIT | 把知识点变成可交互网页/动画的 **Agent Skill 形态**（正好对应我们"技能"机制） |
| | `HarleyCoops/Math-To-Manim` | Python / MIT | 数理概念→Manim 动画，做讲解视频的低成本路线 |
| | `cn-vhql/StoryCraft`、`pretzelai/openlingo` | MIT | 绘本生成 / 语言学习（间隔重复 + 对话陪练） |
| **AI 教育大模型 / 课程** | 华东师大 `EduChat`（Apache-2.0）、`microsoft/ai-edu`、`Datawhale` | — | EduChat 的 MindCare/价值观安全防线，与我们"内容安全+不代写"的护栏同题；ai-edu 是中文课程体系 |

**对我们的取舍建议**（不是全部都要）：

1. **只学三处**：`SmartKBS` 的业务闭环（备课→题库→考试→批改→学情，与我们重合一多半）、`DeepTutor` 的记忆与错题闭环、`EduPlanner` 的教案质量评估维度。
2. **不要学的**：LMS 的课程/选课/学分体系（我们是单校教学工作台，不是教务系统）；直播课堂与 TTS（工程量大且偏离）。
3. **可以立刻用**：`VisualLearning.Skill` 的"知识点→可交互页面"思路，套在我们的技能机制上，产出的就是可交付的教学资源。

---

## 二、pi 是什么（先说清身份）

- 仓库：`earendil-works/pi`（原名 `badlogic/pi-mono`，旧地址 301）；npm scope 现为 `@earendil-works/*`，旧 `@mariozechner/*` 仍可解析到旧版。
- 作者：Mario Zechner（libGDX 作者，GitHub `badlogic`）。MIT。
- 定位：**极简终端 coding agent / harness**。设计主张是"减法"：约千 token 的系统提示、4 个核心工具（`read` / `write` / `edit` / `bash`），**刻意不内置** MCP、sub-agents、plan mode、权限弹窗、background bash；缺的能力用 Extensions / Skills / Prompt templates / npm 包补。
- 包结构（发布包实测）：

| 包 | 作用 |
| --- | --- |
| `@earendil-works/pi-ai` | 统一多模型抽象：`stream()` / `complete()`、thinking 等级、token 与费用统计、20+ provider、OAuth 订阅、OpenAI 兼容端点 |
| `@earendil-works/pi-agent-core` | Agent 运行时：`agent-loop.ts`（本轮移植对象）、`agent.ts`（会话状态/压缩）、事件流、工具类型 |
| `@earendil-works/pi-coding-agent` | CLI harness：交互/print/RPC/SDK 四种模式、session 树、扩展加载、`docs/` 自带设计文档 |
| `@earendil-works/pi-tui`、`pi-web-ui`、`pi-mom`、`pi-pods` | 终端差量渲染 UI、Web 组件、Slack bot、vLLM pod 管理 |

---

## 三、`agent-loop.ts` 精读（我实际读到的结构，953 行）

```
runAgentLoop(prompts, ctx, cfg, emit, signal, streamFn)
  ├ 先把新 prompts 作为 message 事件广播，然后进入 runLoop
  └ runLoop:
      外层 for(;;)  ← follow-up：agent 想停但还有活，续一轮
        内层 while(hasMoreToolCalls || pending.length>0)
          ① prepareNextTurn（可选）：压缩后换上下文 / 换模型；其间到达的插话只取一次，避免一口吞两条
          ② 待处理消息（prepared + steering）逐条 message_start/message_end 入会话
          ③ streamAssistantResponse：transformContext（只改发给模型那份）→ 转 LLM 消息 → 流式拿 assistant
          ④ executeToolCalls（并行）：逐个 tool_execution_start → prepareArguments → 执行 → afterToolCall
             · 结果 **Promise.all 后按声明顺序**回灌，每个都发 tool_execution_end
             · 一批结果 terminate 全为真 → 本批即收束（shouldTerminateToolBatch）
          ⑤ 再取 steering；没有就回到内层判断
        内层退出后取 follow-up；没有就 break
      agent_end(messages)
```

四个钩子就是全部的扩展面，也是我们最该抄的地方：

| 钩子 | pi 里干什么 | 我们的对应物 |
| --- | --- | --- |
| `transformContext` | 改「发给模型的那份」消息（压缩、注入） | 压缩 + RAG 检索注入（原文不动） |
| `beforeToolCall` | 工具执行前介入，可返回拦截结果 | **ApprovalGate**（L1–L4 分级与人工确认） |
| `afterToolCall` | 改写工具结果 | **verifyArtifact 产物校验**、脱敏 |
| `prepareNextTurn` | 轮间换上下文/换模型（压缩后重开） | 检查点续跑、模型路由切换 |

另外两个细节值得记：**工具的装载变化会以 system 消息增量声明给模型**（`declareToolChanges`，只报 added/removed，保证重放一致）；**事件是唯一的观测面**（agent/turn/message/tool 四层），UI 与审计都从事件派生——这正好对上我们的 `EventBus` + 审计。

**pi 没有、我们必须补的**：无权限确认（官方建议丢进容器）、无沙箱、无步数硬预算（靠外层 max_steps）、无内建审计。所以我们**不能照抄全部**，要抄循环骨架 + 钩子面，护栏必须留在我们这边。

---

## 四、已落地的移植（真实代码，非方案稿）

| 文件 | 行数 | 内容 |
| --- | --- | --- |
| `agent-runtime/src/core/pi-types.ts` | 88 | 与上游 `types.ts` 对齐的契约：`PiMessage` / `PiTool` / `PiEvent` / `PiLoopConfig`（含四个钩子与两条消息队列） |
| `agent-runtime/src/core/pi-loop.ts` | 263 | 双层循环 + 并行工具（按序回灌）+ terminate 收束 + 四钩子 + 插话/追加；额外加 `maxTurns` 硬预算（上游没有，属我们的护栏） |
| `tools/pi-loop-test.mjs` | 177 | 16 项断言，不连模型不连浏览器 |

**16 项断言全过**（`node tools/pi-loop-test.mjs`）：

| 用例 | 验证的语义 |
| --- | --- |
| 并行工具 | 快工具先完成（`fast,slow`），但结果按声明顺序回灌（`slow,fast`） |
| 审批拦截 | 被 `beforeToolCall` 拦截的工具**真的没执行**，拦截原因作为失败结果回灌模型 |
| terminate | 全部工具要求收束时只调 1 次模型，不多空转一轮 |
| 插话 | 第二轮模型确实看到了中途插入的用户消息 |
| 错误 | 未知工具、工具抛错都转成 `isError` 结果，循环不崩 |
| 轮数上限 | `maxTurns=3` 时 3 轮后停下，并把"已达轮数上限"写进会话 |
| transformContext | 注入只影响发给模型的那份，会话原文不含伪造消息 |

门禁（本轮真跑）：`check:size` 通过（288 源文件，pi-loop 263 行 < 300）、`check:arch` 通过、`typecheck:core` 通过、`lint` 0 error、`smoke:api` **313/313** 通过（原有链路未受影响）。

---

## 五、接线路线（下一步，按顺序做，每步都能验收）

| 步骤 | 做什么 | 验收 |
| --- | --- | --- |
| **W1** | 适配层 `core/pi-adapter.ts`：把 `ModelRouter.provider.stream()` 包成 `PiStreamFn`，把 `EventBus` 包成 `PiEventSink`，把 `ToolRegistry` 的 `ToolSpec` 包成 `PiTool`（`handler` → `execute`，`digest` → `content`） | 用离线脚本模型跑通一次"读知识库→写文档"任务，事件数与原 `loop.ts` 对齐 |
| **W2** | 把 `ApprovalGate` 接进 `beforeToolCall`，`verifyArtifact` 接进 `afterToolCall` | 冒烟新增：L3 动作被拦截一次、放行一次；产物校验结论出现在工具结果里 |
| **W3** | `loop.ts` 保留"计划步骤"外壳，`kind=browser｜computer` 的步骤改由 pi 循环逐动作驱动（上一份方案里的 GUI 循环用一个 `gui.act` 工具承载） | 夹具站点多页任务在无预置计划下跑通；死循环 ≤6 步终止 |
| **W4** | 压缩：`transformContext` 做"保留最近 N 轮 + 摘要旧轮"，`prepareNextTurn` 做压缩后重开；写入检查点 | 长会话 40 轮后仍可继续，且会话原文可回放 |
| **W5** | 会话树（pi 的 `/tree`）：把会话存成树而非线性数组，支持从任一节点分叉 | `/sessions/{id}/tree` 返回分支；从中间节点续跑不污染原分支 |

> 说明：W1–W5 里**唯一有安全风险的改动是 W3**（让模型自由操作浏览器），因此顺序上把审批与校验（W2）放前面，先有缰绳再放开手。

---

## 六、网络限制（必须说明，避免"已 clone"的误解）

本轮实测：

- `git clone https://github.com/...`：`FAILED — Unable to connect to relay host, errno=10061`（代理不可达）。
- 浏览器直连 `raw.githubusercontent.com` / `cdn.jsdelivr.net`：`ERR_CONNECTION_RESET (-101)`。
- **npm registry 可用**：因此 pi 的源码是通过 `npm pack @earendil-works/pi-agent-core@1.8.0` 等发布包获取，`.js.map` 内含原始 TS（`sourcesContent`），我读的是**原文**而不是编译后的 `dist`。

也就是说：**"直接 git 下来改"这条路在当前网络下走不通**；能做的是"读发布包原文 → 在本仓重写等价内核"——已经这么做了，且带自测。若之后网络放开，改用 `git submodule` 引入上游并保持同步会省力，但护栏（审批/沙箱/审计）仍要留在我们这侧，上游是不提供的。---

## 补记（代理可用后）：真克隆上游并做了保真核对

- **克隆成功**：`git clone --depth 1 https://github.com/earendil-works/pi`，HEAD = `b7a6be86b39cc89e8b392f8327453f108f08a11b`（2026-12-09）。之前失败是网络，不是仓库不存在；现在读的是真仓库源码，而不是 npm 包里的编译产物。
- **仓库比 npm 包更全**：`packages/` 下有 `agent / ai / chord / codemode / coding-agent / durable / env / evals / mcp / schema / telemetry / tui` 十二个包（之前只知道 agent/ai/coding-agent 三个）。
- **保真核对后改了四处（都以 `packages/agent/src/types.ts` 与 `agent-loop.ts` 原文为准）**：
  1. `beforeToolCall` 返回的是 `{ block?, reason?, terminate? }`，不是字符串；我原来的移植用字符串，语义窄了；
  2. `afterToolCall` 是**逐字段覆盖**（`content/isError/terminate` 各自可选，未给的保持原值），不是整体替换；
  3. 被 block 的结果也能带 `terminate`，参与"整批全部收束才停"的规则；
  4. 事件补上 `turn_end`（带 `toolResults`）与 `message_update`（流式增量），与上游 UI 消费方式一致。
- **自测从 16 项扩到 22 项全过**：新增「block + terminate 只调 1 次模型」「afterToolCall 逐字段覆盖」「turn_end/message_update 事件形状」三组断言。
- **仍然刻意不照抄的**（写了理由，不是遗漏）：
  - 上游 `Agent` 用 `EventStream` + `subscribe` 做多消费者广播，我们保留 `emit` 回调即可满足 SSE 单通道，少一层抽象；
  - 上游内置 compaction / session tree / RPC / TUI 四个子系统，我们先只接 compaction 钩子的位置（`prepareNextTurn`），不搬 `tui` 与 `chord`（终端与音乐插件，与教学场景无关）；
  - 上游没有审批弹窗、没有沙箱、没有审计，这三样是我们的硬需求，**必须自己加**，不能因为"照搬"而丢。---

## 七、怎么切到 pi 内核（此前只在代码里，没进文档与部署样例）

切换开关是**环境变量**，不是改代码：

```bash
SUPEREDU_KERNEL=pi   node services/api/src/server.ts   # 逐步决策内核（对齐 pi 语义）
SUPEREDU_KERNEL=plan node services/api/src/server.ts   # 默认：计划驱动内核
```

- **代码位置**：`agent-runtime/src/core/loop.ts` 第 86–87 行判定；`plan` 走原计划步骤执行，`pi` 走 `runKernelPath → runPiTask`。两条路径共用同一套 `tools / gate / events / checkpoints`，前端契约（`plan.updated`、`task.completed`、SSE 帧形状）不变。
- **默认值**：`plan`。原因是不依赖真实模型的场景（离线脚本模型、演示）计划驱动更可预期；`pi` 的价值在"页面/环境会变、需要边看边决定"的任务。
- **已写入 `deploy/.env.example`**（注释形式给出取值与验证命令），部署时按需打开。
- **验收命令**：`npm run test:pi`（`pi-loop` 22 项 + `pi-adapter` 12 项 + `pi-kernel` 13 项）与 `npm run smoke:kernel`（真服务 + 真会话，启动即 `SUPEREDU_KERNEL=pi`，11 项）。

### 各模块与 pi 内核的实际关系（本轮核对）

| 模块 | 走的入口 | 与 pi 的关系 |
| --- | --- | --- |
| 教学备课 / 助学问答 / 办公表格与报送 / 比赛采集 | `submit → runTask`（唯一任务入口） | **同一内核**：`SUPEREDU_KERNEL=pi` 时全部切到逐步决策，无需改模块代码 |
| 浏览器 GUI 循环（`POST /channel/browser/gui-runs`） | `runGuiBrowserTask → runGuiLoop` | 独立自研循环（观察→决策→执行→校验，含预算/重复/审批/失败上限）。**语义同构但不是 pi 实现**：没有 pi 的 `transformContext` / `afterToolCall` 钩子面 |
| 浏览器经典填报 / 提交（`POST /channel/browser/runs`） | `runBrowserTask`（固定脚本） | **刻意不对齐 pi**：这条路径靠"固定脚本 + 计划指纹 + 人工确认"保证可复算，不让模型自由改流程 |
| 电脑控制（驾驶舱） | `routes/cockpit.ts` | 无执行通道（`channel: not_connected`），**谈不上内核对齐** |
| 文档导出 / 表格解析 | 工具层函数 | 不是 agent，按工具被调用，无需内核 |

一个要如实说明的观察：`npm run smoke:kernel` 那次端到端任务里"工具开合配对"统计是 `start=0 end=0`——离线脚本模型只产出文本、没触发工具调用，所以**端到端验的是"内核切换后事件流/快照/收尾不变"，工具真实执行路径由 `pi-adapter` 的 12 项（真写文件、结果以 digest 回灌、白名单外调不动）覆盖**。接真实模型后再跑一次带工具的任务，才算端到端闭合。