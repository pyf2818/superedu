# M28 落地说明：后台能力必备 · Agent 之间只排推荐顺序

## 一、口径修正

上一版的写法是「教学不给 Bash、竞赛不给定时、学生不给脚本」，把后台能力当成了**可选项**，这是错的。
本版改成：

> **后台能力是必备底座。** 每个 Agent 都拿到完整工具集（读写、检索、脚本、定时、子任务一个不少）；
> Agent 之间的差别只体现在**默认推荐顺序**与**说明文案**上，不体现在能力的"有/无"上。

安全不靠砍能力，靠既有三件套：**风险级（`policy/levels.ts`）+ 审批门（`policy/approval.ts`）+ 沙箱（`policy/sandbox.ts`）**。

## 二、现在的行为（含"运行方式"这一条）

**运行方式不设选项**：提交即在服务端跑到终态，界面只显示「n 个在跑 / 一直可以离开本页」。

| Agent | 入口（既有） | 任务 | 工具集 | 默认推荐的（focus） |
| --- | --- | --- | --- | --- |
| 教学 | `/teaching` | 备课、课件、练习讲评 | **全套** | Read/Grep/Glob/WebSearch/WebFetch/Write/Edit/TodoWrite/CronCreate/TaskCreate/Agent |
| 办公 | `/office` | 公文、表格、纪要待办 | **全套** | Read/Write/Edit/Grep/Bash/Glob/TodoWrite/CronCreate/TaskCreate/Agent |
| 竞赛 | `/competition` | 选题、检索实证、方案代码 | **全套** | WebSearch/WebFetch/Read/Grep/Bash/Write/Edit/TaskCreate/TaskOutput/Agent |
| 学习 | 学生端答疑/可视化 | 答疑、练习、可视化 | **全套** | Read/Grep/Glob/WebSearch/WebFetch/Write/TodoWrite |

“全套”的口径：`createToolRegistry().specs(platform)` 返回的工具名集合，与 `specs()`（全集，当前 75 个工具）**完全一致**，
`tools/agent-profiles-test.mjs` 会逐条点名校验 `Read/Write/Edit/Glob/Grep/Bash/WebSearch/WebFetch/TodoWrite/Agent/CronCreate/CronList/TaskCreate/TaskOutput` 在每个 Agent 里都存在。

能力目录（`/meta/capabilities`）当前四个平台都是 **76 项**（75 个工具 + 1 条组合能力条目），只有说明文案与推荐顺序不同。

## 三、代码位置

| 位置 | 作用 |
| --- | --- |
| `agent-runtime/src/tools/profiles.ts` | `AGENT_PROFILES`（label/task/focus/note）+ `MANDATORY_NOTE`；`applyProfile` **只排序不增删**；`missingMandatory` 用于校验"一个不少" |
| `agent-runtime/src/tools/registry.ts` | `specs(platform?)`：传平台 → 按 focus 排序的全集；不传 → 原顺序全集 |
| `agent-runtime/src/core/loop.ts`、`core/kernel-pi.ts` | 用 `input.platform` 取排序后的清单，模型先看到本任务更常用的工具 |
| `agent-runtime/src/index.ts` | `tools/catalog/catalogGroups(platform?)`；导出 `MANDATORY_NOTE`、`focusToolsOf`、`missingMandatory` |
| `packages/ui/src/agent/chat-options.ts` | 删掉 `background` 选项；`submitOptions()` 只带 `multiAgent`，后台执行不再由界面决定 |
| `packages/ui/src/agent/AgentComposer.vue` | 「+」里删掉「运行：前台/后台」一行；只保留「n 个在跑」的服务端计数 |
| `services/api/src/routes/tasks.ts` | 提交时 `background: true` 固定写死，不接受前端关掉；审计与快照同口径 |
| `apps/*/src/app/api-client.ts` | `SubmitInput` 去掉 `background` 字段 |
| `services/api/src/routes/meta.ts` | `GET /api/v1/meta/capabilities?platform=office`，四平台条数一致，说明含"后台能力是必备的" |
| `packages/ui/src/agent/useCapabilityCatalog.ts` | `reload()`：换 Agent 重取目录（条数不变，说明与推荐顺序变） |
| 六个既有视图 | 各自传 platform，不新增页面/导航 |

```ts
const rt = createRuntime({ workspaceRoot });
rt.catalogGroups('teaching').reduce((n, g) => n + g.items.length, 0);  // 与 rt.catalogGroups() 相同
rt.tools('office')[0]?.name;   // 办公的默认推荐排在最前
```

## 四、为什么这样更对

1. **任务会变**：同一个教师今天备课、明天写公文；能力按 Agent 砍掉，跨任务就得换入口，反而逼出"再开一个页面"。
2. **裁剪挡不住风险**：真正危险的是动作本身（对外提交、跑命令），不是它出现在哪个 Agent；风险级 + 审批门才是一致口径。
3. **提示词预算有更好的省法**：把常用工具排前面（focus），比直接删掉更省——需要时模型仍能选到全套。

## 五、自测

```bash
node tools/agent-profiles-test.mjs   # 36 项
node tools/kernel-unify-test.mjs     # 24 项
npm run test:cc                      # 243 + 29
```

`agent-profiles-test` 覆盖：

1. 四个 Agent 的工具集合与全集**完全一致**（必备底座），逐条点名 14 个关键能力；
2. 推荐清单里的工具全部真实存在，且各自排在最前面；四个 Agent 顺序互不相同；
3. 不传平台时仍是原顺序全集（历史调用兼容）；
4. Runtime 层：四个 Agent 的能力目录条数都等于全集，说明文案含"必备"；
5. 导航仍只有三个 Agent 对话入口，没有 `/tools`、`/agents`、`/protocol` 之类新页面。

## 六、已知限制

1. `focus` 只影响顺序与提示，**不做强制拦截**；被"推荐"的是常用工具，不被推荐的不等于不能用。
2. 既有业务工具（`doc.write`、`comp.collect` 等）的语义分组仍按 `protocol-meta.ts` / `catalog.ts` 的统一口径，不按 Agent 另立一份。
3. 学生端同样具备脚本与外部提交能力，实际能否落地由风险级与人工确认决定；若要"学生一律禁用"，那是策略层开关，不该写进分工表。