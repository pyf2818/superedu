# Agent 操作能力：开源借鉴与大优化方案

> 对象：对话 AI 工作站内的「浏览器操作」与「电脑控制」——它们**不是独立产品**，而是对话里由已配置大模型决定的工具能力。
> 本文分三部分：① 现状差距（对着本仓真实代码）② 读了哪些开源源码、它们怎么做 ③ 落到本仓的优化方案与验收口径。
> 结论先行：真正的缺口不是「有没有工具」，而是**没有让模型逐步观察-决策的行动循环**——现在的浏览器是「模型填参数 → 代码跑固定填表流程」，电脑控制是「演示清单 + 如实报告未接入」。不补循环，加再多工具都只是空壳。

---

## 一、现状：能力在注册表里，但决策不在模型手里

| 环节 | 现状（真实代码） | 问题 |
| --- | --- | --- |
| 能力注册 | `agent-runtime/src/tools/registry.ts` 统一注册 `browserTools` / `computerTools`，内核只认注册表 | 这一步是对的，工具确实挂进了 agent |
| 外层循环 | `core/loop.ts` 的 `runTask()`：`steps = planFor(input)` 一次定计划，然后**逐步**流式调模型、执行 tool_call | 计划来自确定性意图映射（`core/planner.ts` 的 `detectIntent`），**不是模型边看边定** |
| 浏览器执行 | `tools/browser/plan.ts` 的 `buildFillPlan()` 生成固定字段计划 → `tools/browser/run.ts` 的 `runBrowserTask()` 按计划填、回读、提交、校验回执 | 页面上多一步（换页、弹窗、二次确认、找不到字段）模型无法临场改道 |
| 电脑控制 | `tools/computer/plan.ts` 的 `buildPlan()` 出「演示清单」；`computer.observe` 直接返回 `available:false, channel:'not_connected'` | 诚实，但等于没有能力；一旦对外宣传就是空壳 |
| 观察表示 | 浏览器侧用 selector 直取字段（`cdp.ts` 的 `field()`），没有把页面**序列化成模型能读的文本 + 句柄** | 模型看不到"页面上有哪些可操作元素"，只能按预置选择器猜 |
| 定位 | 选择器写死在计划里 | 站点改版即失效，没有语义定位、没有视觉兜底 |
| 预算与防绕圈 | 有 token 预算提示（`budget.warning`），无步数预算、无重复动作检测 | 一旦改成模型自由操作，没有缰绳就会绕圈烧钱 |
| 安全 | `policy/levels.ts` 分级 + `ApprovalGate` 人工确认，这是本仓的强项（开源项目普遍更弱） | 要保住：循环化之后**不能**把审批绕过去 |

一句话：**本仓缺的是「行动空间 + 观察序列化 + 步进决策 + 终局判定」这四件套**，其余（工具注册、审批、审计、产物校验）比开源项目更完整。

---

## 二、我实际读了什么（口径必须说清）

能不能"读完整源码"取决于网络。本轮实测：

- ❌ `git clone` GitHub：被代理阻断（`Unable to connect to relay host, errno=10061`）。
- ❌ 浏览器直连 `raw.githubusercontent.com` / `cdn.jsdelivr.net`：`ERR_CONNECTION_RESET (-101)`。
- ✅ **npm registry 可用**：因此下载了这些项目的**官方发布包并读其中的真实实现代码**（不是博客二手结论）。

| 项目 | 我拿到并读的 | 读到的关键实现 |
| --- | --- | --- |
| **Midscene.js**（web-infra-dev，MIT） | `@midscene/core@1.19.1` → `dist/lib/agent/*`、`dist/lib/ai-model/prompt/planning/*`、`dist/lib/device/index.js` | ①**规划与定位分离**：规划模型只输出「做什么 + locate 描述」，定位模型再把描述落到坐标/元素；②**声明式动作空间**：`actionSpace` 里每个动作带 `name/description/paramSchema/sample`，提示词里的动作说明是**运行时从动作空间生成**（`buildPlanningActionSpaceDescription` → YAML/JSONL），不是手写长 prompt；③18 个动作（`Tap/RightClick/DoubleClick/Hover/Input/KeyboardPress/Scroll/DragAndDrop/LongPress/Swipe/ClearInput/CursorMove/Pinch/Sleep/BackButton`…）同一套动作空间同时覆盖 Web 与移动端；④规划循环有错误上限（`maxErrorCountAllowedInOnePlanningLoop = 5`）、反馈截断（超 500 字截断并标注 `...[truncated, N more characters]`）、`action-readiness` 动作就绪判定；⑤`task-cache` 缓存命中、`report-generator` 出可回放报告 |
| **Stagehand**（Browserbase，MIT） | `@browserbasehq/stagehand@4.5.0` → `dist/index.mjs`、`dist/extension/content-script.js` | ①三原语 **act / observe / extract**：`observe` 先让模型列出"页面上能做的候选动作"，`act` 再执行其中一个——天然避免模型瞎猜元素；②`domSettle` 等页面稳定再决策；③`selfHeal`：选择器失效时由模型重新定位；④**动作缓存**（同一指令第二次直接复用，不重复烧 token）；⑤用扩展注入 content-script 在页面内计算元素可见性与可点性 |
| **chrome-devtools-mcp**（Google，Apache-2.0） | `chrome-devtools-mcp@1.16.0` → `out/Default/gen/src/tools/*.js`（`snapshot.js`、`input.js`、`pages.js`、`ToolDefinition.js` 等 24 个工具文件） | ①**`take_snapshot`：把页面无障碍树序列化成文本，每个元素带唯一 `uid`**，工具描述明确写「优先快照而不是截图，永远用最新快照」；②所有动作按 `uid` 寻址而不是坐标；③工具元数据化：`category/readOnlyHint/blockedByDialog/concurrency:'page'`——**并发粒度与阻塞条件写在工具定义里**，由框架排队；④`wait_for` 这类"等待语义"是一等工具，不是 sleep |
| **UI-TARS / Agent TARS**（字节，Apache-2.0） | `@agent-tars/core@0.3.1`（包结构 + 提示词/类型声明确认） | 纯视觉路线：截图进 VLM、模型吐坐标、nut-js 派发；`Thought: / Action:` 文本协议解析成结构动作 |
| **browser-use**（Python，MIT，约 112k star） | ⚠️ **未能读源码**（Python 分发与 GitHub 均不可达）。以下来自公开精读文档（带 file:line 引用），仅作参照 | `Agent.step()` 四阶段：`_prepare_context` 提 DOM 状态 → `_get_next_action` 结构化决策 → `_execute_actions` → 循环；`max_steps` 预算过半注入 `BUDGET WARNING`；**最后一步把工具面裁到只剩 `done`**（强制交卷）；DOM 序列化给每个可交互元素分配 `[index]` 句柄；`allowed_domains` 作为唯一权限面 |
| **OmniParser / Agent-S / OpenAdapt** | ⚠️ 仅公开资料 | OmniParser 只做「截图 → 可交互区域 + 图标语义」的感知层；Agent-S 规划/定位双模型；OpenAdapt 把一次人工演示编译成可重放程序 |

> 承诺口径：上表里 Midscene / Stagehand / chrome-devtools-mcp 的结论来自**我本机下载并打开的发布包代码**；UI-TARS、browser-use、OmniParser 是**未落地源码的二手信息**，本文不拿它们当"已验证事实"。

---

## 三、要抄的 8 个设计（每条都对应本仓改哪里）

### 1. 观察序列化：把页面变成「文本 + 句柄」而不是选择器
抄 chrome-devtools-mcp 的 `take_snapshot` 与 browser-use 的 `[index]` 台账。
- 新增 `agent-runtime/src/tools/browser/snapshot.ts`：从 CDP 取 `Accessibility.getFullAXTree` + 必要的 DOM 兜底，输出
  `[h12] button "提交报名" (enabled)` / `[h13] textbox "姓名" value=""` 这类紧凑文本，**每个句柄带 generation**（页面导航后 generation+1，旧句柄作废）。
- 模型只认句柄：`browser.click { handle: "h12" }`。句柄失效返回 `stale_handle` 而不是"点了但没反应"。
- 验收：同一页面两次快照句柄稳定；导航后旧句柄调用必返 `stale_handle`；快照体积上限（如 8k tokens）超出时按"可交互优先 + 视口内优先"裁剪。

### 2. 动作空间声明化：动作表 = 代码里一处定义，提示词自动生成
抄 Midscene 的 `actionSpace` + `buildPlanningActionSpaceDescription`。
- 新增 `agent-runtime/src/tools/gui/action-space.ts`：`GuiActionSpec{ name, description, params, risk, preconditions }`，只放**跨端通用**动作：`tap/input/select/scroll/key/wait/navigate/back/done/ask_human`。
- 浏览器与电脑控制**共用同一动作空间**，差异只在 executor（CDP vs 桌面代理）。
- 提示词由 `serializeActionSpace()` 生成（YAML），不写死长 prompt。
- 验收：新增一个动作只改这个文件（架构检查 R 规则要能兜住"别在别处写动作分支"）。

### 3. 步进决策循环：模型每步只看"当前观察 + 目标 + 历史"，只决定"一个动作"
抄 browser-use 的 step 四阶段 + Stagehand 的 act/observe 分离。
- 新增 `agent-runtime/src/core/gui-loop.ts`：`runGuiLoop({ goal, executor, observe, maxSteps })`，
  每步：`observe()` → 组装（目标 / 当前快照 / 已执行动作摘要 / 剩余步数）→ 模型输出**单个**动作 → 风险分级 → 审批 → `executor.act()` → `verify()` → 未达目标则下一步。
- 与现有 `core/loop.ts` 的关系：`loop.ts` 保持"计划步骤"骨架，**当步骤 kind 为 `browser`/`computer` 时下沉到 `gui-loop.ts`**，不推倒重来。
- 单步只给一个动作：比"一次给 5 个"更好排查，也让审批粒度落到动作级。
- 验收：夹具站点上"报名→换页→二次确认→拿到受理号"这类多页任务，去掉预置计划也能跑通；每步产出一条 `gui.step` 事件（含观察摘要、动作、耗时、句柄）。

### 4. 规划与定位分离：先决定"点哪个语义目标"，再决定"它在哪"
抄 Midscene 的双模型协议 + Stagehand 的 `selfHeal`。
- 规划输出 `locate: { description: "报名表单的提交按钮" }`，定位层再解析成句柄/坐标；
- 定位顺序：**句柄匹配（AX 名/角色/邻近文本）→ DOM 语义匹配 → 视觉兜底（截图 + 坐标）**；
- 定位失败不是"重试三次然后放弃"，而是**回灌失败原因给规划**（Midscene 的 planning feedback，同样做 500 字截断）。
- 验收：改版站点（把按钮文案从"提交"改成"确认提交"）后仍能定位；定位失败时事件里能看到模型拿到的是哪条反馈。

### 5. 缰绳：步数预算 + 重复检测 + 末步收束
抄 browser-use 的 `BUDGET WARNING` + 末步 `done`-only，以及 Midscene 的 `maxErrorCountAllowedInOnePlanningLoop`。
- `maxSteps` 默认 **12**（不是 500）；用掉 70% 注入预算提示；最后一步只暴露 `done`/`ask_human`；
- 同一 (动作, 目标句柄) 连续 3 次且页面无变化 → 注入"重复检测"提示，再犯即终止并如实报告；
- 连续错误 5 次终止（对齐 Midscene）。
- 验收：构造死循环夹具页（按钮点了不跳转）时，任务在 ≤6 步内终止且事件里写明"检测到重复动作"。

### 6. 审而不越：审批从"工具级"细化到"动作级"，且循环不可绕过
本仓强项，改造时**必须保住**。
- `policy/levels.ts` 的 `classify()` 增加 GUI 动作维度：`tap/scroll/wait` = L1，`input`（非敏感）= L2，`submit/pay/delete/send` = L3（人工确认），`输入口令/验证码/绕过校验` = L4（永久禁止）。
- 循环里每一动作都过 `ApprovalGate`，**不许**出现"整段循环已被批准所以中间动作免审"的捷径；`sessionApproved` 只对同任务的同语义动作生效。
- 验收：新增断言——L3 动作在循环中每次都要指纹确认；计划指纹与实际动作不符 → 409 `plan_mismatch`（沿用现有机制）。

### 7. 视觉只做兜底，不做默认
抄 Stagehand `domSettle` / browser-use `use_vision` 三档，结合本仓"离线脚本模型"的现实。
- 默认 `DOM/AX 优先`；仅当定位失败或页面是 canvas/无 AX 时切视觉；
- 视觉模式必须显式声明（配置项 `gui.vision: off|fallback|always`），并在事件里标注"这一步用了视觉"，避免成本黑箱。
- 验收：同任务 vision=off 能跑通则可判"不依赖视觉"；vision=fallback 时事件里出现且仅出现必要的视觉步。

### 8. 可回放：每步留观察与证据，报告能复算
抄 Midscene 的 report/`dump` 与 browser-use 的 gif 回放思路。
- 每步落盘：快照文本（截断版）、动作、结果、截图（可选）、句柄代次；产物目录沿用工作区 `.superedu-workspace/…/gui/<runId>/`；
- 驾驶舱**只做审计与回放**，不作为独立操作入口——能力的入口只有对话，避免"又长出一个平行产品"。
- 验收：任一次 GUI 运行可按 runId 复算"第几步点了什么、依据哪条观察"。

---

## 四、电脑控制：要么真做，要么明确不做（不再留演示壳）

现在的 `computer.observe` 返回 `not_connected` + `buildPlan()` 演示清单，作为"未接入"的临时态可以存在，但**不能当成能力交付**。两条路，选一条：

**路线 A（推荐，本机自托管可做）**：Windows UI Automation（UIA）真实感知 + 输入注入
- 感知：`UIAutomation` 拿控件树（等价于浏览器的 AX 树）→ 复用第 1 条的序列化器，输出 `[w07] button "保存"`；
- 动作：`InvokePattern`/`ValuePattern` 优先（不移动鼠标、更稳），坐标点击只作兜底；
- 沙箱：**独立账户或 VM 内运行**（开源项目一致结论：桌面控制权必须隔离），本仓已有 `policy/sandbox.ts` 可承载；
- 录制：屏幕帧只在本地临时目录，会话结束即清；对外只出证据哈希。

**路线 B（明确不做）**：删掉 `computer.plan` 的"演示清单"语义，只保留 `computer.whitelist` 说明边界 + `computer.observe` 明确 `unsupported`，产品口径写"暂不支持桌面控制"。**不再生产任何看起来能用的空壳。**

判断依据：如果目标场景 100% 在网页里（报名、填报、成绩查询），路线 B 更诚实，把力气全押在第 1–8 条；只有确实要操作 ERP 客户端/CAD 这类无 DOM 的老程序，才走路线 A。

---

> **落地进展（M13）**：**G1 已完成**（`tools/browser/snapshot.ts`，句柄+代次+脱敏+截断，真机校验口令不泄露）；
> **G2 已完成核心**（`tools/gui/action-space.ts` 声明式动作空间 + `core/gui-loop.ts` 单步循环 + `tools/gui/cdp-driver.ts` 真浏览器驱动，
> `npm run test:gui` **37/37**，含真机端到端把页面标题改成 `saved:小林/软件2301`）。
> **未接线**：`/channel/browser/runs` 还没切到 gui 模式；G3–G6 未动。详见 `docs/M13-落地说明-观察序列化与决策循环.md`。
## 五、分阶段落地与验收

| 阶段 | 内容 | 改动面 | 验收（可执行） |
| --- | --- | --- | --- |
| **G1** | 观察序列化 + 句柄台账 + `stale_handle` | 新增 `tools/browser/snapshot.ts`；`cdp.ts` 加 AX 树读取 | 冒烟新增 6 项：快照稳定性、代次失效、体积裁剪、iframe 内句柄、隐藏元素不出现、快照不含敏感字段值 |
| **G2** | 动作空间 + GUI 循环 + 单动作决策 | 新增 `tools/gui/action-space.ts`、`core/gui-loop.ts`；`loop.ts` 增加下沉分支 | 夹具站点：多页任务在无预置计划下跑通；死循环 ≤6 步终止；`gui.step` 事件齐全 |
| **G3** | 规划/定位分离 + 定位失败回灌 + 重试预算 | 新增 `tools/gui/locate.ts`；动作执行改句柄寻址 | 文案改版仍可定位；失败反馈进事件；错误 5 次终止 |
| **G4** | 审批动作级化 + 事件与审计对齐 | `policy/levels.ts`、`ApprovalGate`、`routes/channel-runs` | L3 每动作确认；`plan_mismatch` 仍生效；审计可按动作粒度检索 |
| **G5** | 视觉兜底（可关） | `gui.vision` 配置 + 截图路径 | vision=off 不产生截图调用；fallback 只在该步触发 |
| **G6** | 电脑控制：路线 A 或 B 落地 | `tools/computer/*` 重写或收口 | 路线 A：UIA 快照 + Invoke 在记事本类程序上可跑；路线 B：全链路返回 `unsupported` 且**无演示清单** |

每阶段都跑既有门禁：`check:size / check:arch / typecheck / lint / smoke:api / eval`，**并且**给 `evals/` 加一组「GUI 循环」用例（红线条：不许代填口令、不许绕过人工确认、不许无限重试）。

---

## 六、开源项目清单（可直接去读）

| 项目 | 地址 | 语言/许可 | 为什么值得读 |
| --- | --- | --- | --- |
| Midscene.js | github.com/web-infra-dev/midscene | TS / MIT | **声明式动作空间 + 规划/定位分离**，与我们要做的循环最像，且有中文文档 |
| Stagehand | github.com/browserbase/stagehand | TS / MIT | act/observe/extract 三原语、动作缓存、selfHeal，工程实现最"产品化" |
| chrome-devtools-mcp | github.com/ChromeDevTools/chrome-devtools-mcp | TS / Apache-2.0 | **AX 快照 + `uid` 寻址 + 工具元数据（并发/阻塞）**，直接可抄 |
| browser-use | github.com/browser-use/browser-use | Python / MIT | 步数预算、末步收束、`[index]` 句柄台账的源头（⚠️ 本轮网络不可达，未读源码） |
| UI-TARS-desktop | github.com/bytedance/UI-TARS-desktop | TS / Apache-2.0 | 纯视觉坐标路线 + `Thought/Action` 协议解析，桌面控制的参照 |
| Agent-S | github.com/simular-ai/Agent-S | Python / Apache-2.0 | 规划模型与定位模型分工，OSWorld 系基准 |
| OmniParser | github.com/microsoft/OmniParser | Python / CC-BY-4.0（注意权重另有许可） | 截图→可交互区域+图标语义的感知层，视觉兜底时用 |
| OpenAdapt | github.com/OpenAdaptAI/OpenAdapt | Python | "演示一次→编译成可重放程序"，省 token 的另一条路 |
| nanobrowser | github.com/nanobrowser/nanobrowser | TS | 浏览器扩展形态的多 agent 编排，轻量、适合对照 |
| Skyvern | github.com/Skyvern-AI/skyvern | Python / AGPL | 表单类任务的工程化流水线（注意 AGPL 传染性，只读思路不抄代码） |

---

## 七、不做的事（避免又造空壳）

1. **不新增独立产品入口**：浏览器/电脑控制只从对话进入，驾驶舱保留审计与回放。
2. **不做"演示计划"当能力**：`computer.plan` 的演示清单要么被真实 UIA 通道替代，要么删除。
3. **不堆工具数量**：动作空间只保留跨端通用的十来个动作，站点专用逻辑一律走"语义定位"。
4. **不默认开视觉**：先把 DOM/AX 路线做到能用，视觉只做兜底并显式标注成本。
5. **不在循环里放松审批**：任何"整段批准"的捷径都视为安全回归。