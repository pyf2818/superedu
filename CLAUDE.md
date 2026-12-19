# superedu 项目协作入口

面向高职 / 高校的 AI 教学工作站：一个入口承载教学、办公、比赛、助学四类 Agent，三端分离，后端为 Node 单进程 + 文件存储。

## 启动

```bash
npm install
npm run tokens        # 首次必须
npm run dev           # API 8787；teacher 5173；student 5174；admin 5175
```

分开启动：`npm run dev:api`、`npm run dev:teacher`、`npm run dev:student`、`npm run dev:admin`。

## 技术栈

Node.js >= 20，TypeScript，Vue 3，Vite，原生 `node:http`，JSON / JSONL 文件存储，OpenAI-compatible 外部模型。无内置假模型；测试替身只能经 `SUPEREDU_MODEL_MODULE` 注入。

## 目录约定

- `agent-runtime/`：Harness 主循环、工具协议、审批、检查点、事件总线、模型适配。
- `services/api/`：HTTP 路由、认证、会话、业务服务、审计、SSE。
- `apps/`、`packages/`：三端 SPA 与共享 SDK / UI。
- `evals/`、`tools/`：评测集、冒烟、压测、工程门禁。
- `docs/`：产品、架构、落地、评测、比赛收口文档。

## 权威文档

- 产品与启动：`README.md`
- 比赛自评：`docs/比赛评分-自评与证据.md`
- 搭建与复现：`docs/比赛评分-搭建与复现记录.md`
- 性能方案与实测：`docs/superpowers/specs/2026-12-17-performance-first-principles.md`
- 工程红线：`docs/架构与文件组织规范.md`

## 当前状态（2026-12-17）

- `typecheck`、`build`、`pi-loop` 22/22、`smoke-kernel` 11/11、`session` 37/37、`model-profile-cache` 回归通过。
- `eval` 当前 60/78、`question` 9/10，来源于工作区既有 WIP；失败集与 HEAD 基线一致，不要归因于性能优化。
- 管理接口性能优化已落地：100 并发 RPS 5976.1，p99 52.7ms；端到端任务耗时仍由外部 LLM 主导，不能宣称整体 100×。
- 大量用户 WIP 未提交；修改 `router.ts`、`settings-routing.ts`、两端 `useAgentTask.ts`、`session/store.ts`、`hooks.ts` 前先确认归属，避免覆盖在途工作。

## 对话记录口径（2026-12-18）

- 一段对话的真相在服务端：`services/api/src/conversation/store.ts` + `routes/conversations.ts`，按「账号 + 生效工作区」存，`npm run test:conversation` 覆盖（49 项）。
- 记录跟着目录走：换工作空间换一套列表，别的目录里的记录按 404 处理；`forgetSpace` 只从列表移除空间，不动记录。
- 删除是级联的：`runtime.forget(taskId)` 清事件日志/断点/落盘帧/记忆告警，`sessions.dropTasks` 清会话前文，BroadcastChannel 让所有窗口一起清对话区。
- 点侧栏工作伙伴＝新建该 Agent 的会话；发第一条消息才在服务端落记录。localStorage 快照只是缓存，恢复时校验 `conversationId`，服务端没有就不恢复。
- 任务号失效（服务重启/记录已删）时追问会在同一段对话里另起一个任务接着跑（`runFollowUp`）；游客登出清内存前文（`sessions.dropUser`），试用记录仍保留。

## 提交前红线

```bash
npm run typecheck:core && npm run typecheck
npm run build
npm run smoke:api
node tools/eval-runner.mjs --spawn
git checkout HEAD -- evals/report-latest.json   # 评测产物默认不入库
```

不得硬编码密钥；输入在边界校验；错误不泄露敏感信息；角色策略、归属判定、高风险动作审批不可关闭。
