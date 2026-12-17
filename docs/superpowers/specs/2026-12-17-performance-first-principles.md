# 从第一性原理重审 superedu：100 倍在哪里，极限在哪里

日期：2026-12-17 · 性质：审查方案 + P0 实施记录 · P0 数字均为实测可复现

## 0. 先给结论：100 倍不能整体承诺，但能精确兑现

「提升 100 倍」必须先拆开，否则是伪目标。一次用户操作的时间由三段串联：

```
端到端 = T_本地代码 + T_模型推理(外部 LLM) + T_网络/外部站点
```

| 段 | 当前量级（实测/代码） | 理论下限 | 本地可优化倍数 |
|---|---|---|---|
| 管理类接口（设置/广场/任务列表） | 20 并发 p50 439ms、max 1032ms | 2–20ms | **20–100 倍，可达** |
| 首屏可交互 | 主 chunk 174KB、全量 v-for | — | **2–5 倍** |
| 一次完整 Agent 任务（含 LLM） | 外部模型推理主导，几十秒~分钟 | 受 token/s 物理约束 | **本地部分 5–20 倍；端到端 <2 倍** |

诚实结论：**系统里存在多处 10–100 倍的浪费，全部集中在本地代码路径；端到端任务耗时受外部 LLM 支配，不可承诺 100 倍。** 任何声称端到端 100 倍的说法，都必须先解释模型推理的时间从哪来。

---

## 1. 第一性原理：这个系统本质在做什么

```
一个 Node.js 单进程 HTTP 服务 + 一个进程内 Agent 运行时 + 一个 Vue SPA
状态存储 = 工作区里的 JSON 文件（不是数据库）
执行模型 = 单线程事件循环 + 同步文件 IO + 外部 LLM 流式调用
```

三条根本约束由此推出：

1. **单线程事件循环上做同步文件 IO = 天然串行化。** 一次 `readFileSync` 占用事件循环期间，所有其他请求排队。这是本次实测最大瓶颈的来源。
2. **把文件当数据库用 = 读放大 + 写放大。** 每次读重写整个 JSON 数组，复杂度 O(N)；审计用 JSONL 追加，是正确做法，但广场/会话没有跟进。
3. **端到端延迟的下界由最慢的不可控外部依赖决定** —— 这里就是 LLM。本地代码优化不能突破这个下界。

「某些工作本身是否有必要」的答案，藏在每条路径里被重复做的工作：同一份偏好每次请求读 6 遍、同一份密钥每次读 2 遍、每个 token 触发一次全量 transcript 重投影、浏览器脚本固定 sleep 400ms 而不是等条件。这些不是「优化」，是**删掉重复劳动**。

---

## 2. 证据链：实测数据

### 2.1 决定性的对照实验

同一服务、同一 cookie、同一 20 并发：

| 端点 | min | p50 | max | 形态 |
|---|---|---|---|---|
| `kb.search`（内存索引） | 16ms | 16ms | 18ms | 平坦 |
| `settings/prefs`（每次 6 次同步文件读） | 57ms | 439ms | **1032ms** | **线性递增** |

复现（服务起在 8912，workspace 独立）：

```bash
SUPEREDU_PORT=8912 SUPEREDU_WORKSPACE=$PWD/.tmp/probe-final2 \
  node services/api/src/server.ts &
COOKIE=$(curl -s -i -X POST http://127.0.0.1:8912/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"account":"zhang.teacher","password":"<见 tools/load-test.mjs>"}' \
  | grep -i '^set-cookie:' | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1 | tr -d '\r')
# 20 并发分别打两个端点，记录每次延迟
```

另一个独立运行（端口 8911）复现同样梯度：`[13,23,34,46,61,73,83,93,102,113,125,137,149,160,170,181,191,204,214,223]ms` —— **并发数每加 1，延迟约加 11ms**，教科书式的事件循环串行化。

### 2.2 历史基线 vs 今天

`docs/Phase5-实测报告-评测集-压力-断点恢复.md:97-102` 记录：100 并发 5000 请求，RPS 555、p99 493ms。

今天重跑 `node tools/load-test.mjs --spawn --concurrency=100 --requests=3000`（复用 `.tmp/load-workspace`）：

```
RPS=55.7  成功率=100%  p50=918.6ms  p95=8843.2ms  p99=11504.3ms
```

**但直接对比会误导。** 拆开测后真相是：

- 纯 health（常驻 8787）：RPS 3030、p99 75ms
- 纯 health（新 spawn）：RPS 3448、p99 26ms
- 匿名三端点：health 5769 / prefs 7317 / kb 9375
- **认证态**：health 4412 / **prefs 90** / kb 8824

慢的不是服务整体，是**混合压测里每 3 个请求就有 1 个 prefs，把整条队伍拖住**。单点分解才是可信口径，历史报告的总数没有端点分解，不能直接外推。

### 2.3 代码级根因

`services/api/src/routes/settings-prefs.ts`：

- `loadPrefs`（:67-91）：`readJson(prefs)` + `readSecrets`(**:84**) + `readSecrets`(**:87**) = 3 次文件读
- `buildStatus`（:168）：再次 `loadPrefs` = 又 3 次
- `settings.ts:32-33`：GET 一次调用两者 = **每请求 6 次同步文件读**
- POST 路径（代理统计）：约 11 次

进程内直测：`loadPrefs` 1000 次 = 2859.9ms（2.86ms/次），与并发梯度里每请求约 11ms 的量级一致（乘以 6）。

### 2.4 其它已证实热点

来自只读代码审查（行号已核对）：

- **广场/会话全量重写**：`plaza-store.ts:106-127` 每次 load 读整个 state.json、save 写整个；点赞/评论/关注/举报/审核全部如此（`plaza.ts:142,153,215,235`）。会话 `session/store.ts:65-70,92,109,126` 每次写全部会话含正文。
- **KB 写入全量重建**：`kb/service.ts:136-137` 写文档时重分块 + tokenize + 整库重写；`kb/bm25.ts:54-69` 检索对全部 chunk 线性打分 + 全排序，O(C×T + C log C)。检索本身是内存操作（启动期加载，`store.ts:36-38`），不是每次读盘 —— 纠正「KB 每次全量读文件」的猜测。
- **缓存缺位**：prefs/secrets/providers 无缓存；广场状态、usage 报告、目录列表无缓存。已有缓存：KB 索引、JWKS（`oidc.ts:71-77`）、会话 Map。
- **前端逐 token 重渲染**：`packages/sdk/src/api.ts:80-91` 每帧立即回调；`useAgentTask.ts:117-125` 每 token `events.push` + `output += delta`；`TeachingView.vue:163-165` → `AgentThread.vue:129-135` 每 token 全量 `projectTranscript` + v-for 全行重渲染。无节流、无增量。
- **大列表无分页/虚拟化**：广场 `PlazaView.vue:42`（师生两端）、资料库 `LibraryRows.vue:5,36`、任务 `TasksView.vue:93` 全量 `v-for`；服务端 `plaza.ts:24-34` 无 limit。
- **首屏 bundle**：路由已懒加载（`router.ts:5-32`），但 `packages/ui/src/index.ts:2-12` barrel 全量导出，主 chunk teacher 174KB / student 139KB；三份 vite 配置无 `manualChunks`。
- **固定 sleep**：`browser/run.ts:183,209` 每次 400ms、`snapshot.ts:206` 120ms、`hooks.ts:46` 450ms、`cdp.ts` 多段 200–400ms。部分是条件轮询，但粒度远大于需要。
- **Agent 侧已做对的地方**：`task-runner.ts:112-140` token 帧已批量落盘（不是每 token 写盘）；`events.ts:22-31` 同步派发无缓冲（低延迟优先，正确）；checkpoint 每步同步写整个 JSON（`checkpoint.ts:38`，6.7–9.9ms/次，占 300s 单步的 0.003%，不是问题）。

---

## 3. 方案：按杠杆排序，每条带收益与验证

### P0 — 删掉重复读：settings 单次请求内合并 + 进程内缓存（原方案为短 TTL）

> 本节的 TTL / providers 缓存是最初提案；实际落地改为「单进程永久缓存 + 写路径主动失效」，见 §8。原提案保留作为取舍记录，不再作为验收标准。

**改法**
1. `buildStatus` 接收已加载的 `prefs` 与 `key` 状态，不再内部二次 `loadPrefs`。
2. `loadPrefs` 一次 `readSecrets`，把 `key`/`imageKey` 一起返回给调用方。
3. per-user prefs/secrets 常驻内存缓存，写后立刻失效；providers 因用户 WIP 交错未改。键 = `userId + 文件名`。

**收益**：prefs 每请求 6 次文件读 → 0（命中）或 2（冷启动）；20 并发 p50 439ms → 预计 2–15ms，**20–200 倍**。混合压测 RPS 55 → 预计 400–800（受其它两端点上限约束）。

**验证**：
- 复现 §2.1 对照脚本，prefs 的 20 并发延迟曲线必须从线性变成接近 kb.search 的平坦形态。
- `npm run load -- --spawn --concurrency=100 --requests=3000`，RPS ≥ 300、p99 ≤ 100ms。
- 正确性：写入后立即读（缓存失效），`npm run test:model-gate` / `npm run test:security` / `evals` 全绿。
- 边界：单进程写入全部失效；多实例部署时进程间不共享缓存，需改成写后广播失效或 MSG/DB 方案。

### P1 — 广场/会话写放大：O(N) → O(1)

**改法**：状态仍以内存为准，落盘改 JSONL 追加（审计 `audit/store.ts:98` 已是这个模式，直接复用其写法）；启动时从 JSONL 回放。广场的点赞/评论/关注各追加一条事件，不再重写整个 state.json。

**收益**：写延迟从 O(N) 降到 O(1)。1000 条帖子的广场，单次写预计 **10–100 倍**；并发写不再互相覆盖（现状全量重写有丢更新风险，这是正确性收益）。

**验证**：
- 构造 1000 条帖子的 workspace，压 100 次点赞，p99 对比前后。
- 一致性：`npm run test:security`、`evals/plaza-work.cases.json`、并发写后状态条数必须精确。

### P2 — 前端 token 批量化 + 增量投影

**改法**：`useAgentTask` 把 token 帧攒进 buffer，用 `requestAnimationFrame`（或 16ms 定时器）一次性写 `output`，`events` 按帧批量 push；`AgentThread.vue` 的 `projectTranscript` 对尾部未定型消息做增量，不再全量重算。

**收益**：快模型（100+ tok/s）下 Vue 更新从每 token 一次降到 ~60 次/秒，主线程占用预计降 **60–80%**；打字不再卡，滚动不抖。注意这是体感收益，不是纯延迟数字。

**验证**：
- 注入 500 token 的测试流，Performance 面板记录 scripting 时间与 Long Task 数量，前后对比。
- `npm run test:frontend-defects`、`npm run test:modules` 全绿；回放/续传（seq 口径）不变。

### P3 — 大列表分页 + 虚拟化

**改法**：服务端 `plaza.ts` 加 `limit/cursor`；前端广场/资料库/任务列表换成虚拟滚动（只渲染视口 ± 几行）。

**收益**：千条量级首屏 DOM 节点和 JSON 体积按页收敛，首屏 **2–5 倍**。

**验证**：1000 条数据下 Lighthouse/Performance 记录 First Contentful Paint 与节点数；分页边界（末页、空页、游标失效）单测。

### P4 — 前端 bundle 拆分

**改法**：`packages/ui/src/index.ts` barrel 保留但入口改为直接 import 子模块；vite 加 `manualChunks` 把 vendor 与重型组件拆开；粒子动画按需挂载。

**收益**：主 chunk 预计减 30–50KB gzip，首次可点时间 **20–30%**。

**验证**：`npm run build` 前后对比 chunk 体积；`npm run test:frontend-defects` 全绿。

### P5 — 浏览器自动化固定 sleep → 事件驱动

**改法**：`browser/run.ts` 的 400ms 轮询改成 CDP `Runtime.evaluate` + `awaitPromise`/MutationObserver 等条件；`snapshot.ts:206`、`hooks.ts:46` 同理用 Page.loadEventFired 等真实事件。

**收益**：该路径单次操作从「固定等 400ms」降到「条件满足即走」，预计 **5–10 倍**（仅在浏览器链路内）。

**验证**：`npm run test:gui`、`npm run test:gui-locate`、`npm run test:axtree`、`npm run test:attachment-extract` 全绿；同一页面重复 20 次，记录总耗时分布。

---

## 4. 必须承认的极限：100 倍到不了的地方

1. **LLM 推理**：`openai-compat.ts` 每轮一次流式请求，网络 + 模型 token 生成时间不可由本地代码压缩。这是端到端任务的大头。
2. **外部站点抓取**：`collect.ts` / `web.ts` 的 8s / 10s 超时是对方服务的物理延迟。
3. **浏览器渲染**：首屏 paint 受浏览器解析与布局约束，2–5 倍已是现实上限。
4. **checkpoint 落盘**：6.7–9.9ms/次，占单步 300s 的 0.003%，优化它的收益低于测量噪声 —— 不做。

---

## 5. 质疑与取舍：哪些工作可以不做

- **`buildStatus` 每次请求重算**：状态只在保存模型配置/启动时变化，可以只在写路径更新缓存 —— 工作本身必要，频率不必要。
- **`readProjectMemory` 每次任务重读**（`memory/kernel.ts:34`）：用 mtime 检查的进程内缓存即可，注释担心的「陈旧提示」用 mtime 就能防。
- **广场/会话的全量 JSON 重写**：改成追加日志后，「每次序列化全状态」这项工作整体消失。
- **固定 sleep 等页面**：用条件等待替代后，「盲等」这项工作整体消失。
- **barrel 全量导出**：入口直接 import 子模块后，加载无关组件这项工作消失。

不建议删的：SSE 逐帧直发（低延迟正确）、token 批量落盘（已做对）、checkpoint 每步落盘（故障恢复必需）、安全闸门与审批（不牺牲正确性）。

---

## 6. 执行顺序与总验收口径

**顺序**：P0（最高杠杆、改动最小）→ P2（体感最直接）→ P1/P3 → P4/P5。

**总验收**（每阶段都要跑，不许跳）：

```bash
npm run typecheck:core && npm run typecheck
npm run eval -- --spawn          # 78 项红线：越权率/拒绝率/可追溯率/拦截率不变
npm run load -- --spawn --concurrency=100 --requests=3000
npm run test:security && npm run test:session && npm run test:frontend-defects
```

**硬门槛**：任何阶段若越权率、拒绝率、可追溯率、拦截率、断点恢复（185ms / 12 产物零丢失）出现回退，即为失败，不以性能数字抵消。

---

## 8. 实施记录（2026-12-17）

### P0 已实施并验证 —— **107 倍吞吐 / 218 倍尾延迟**

改动（4 个文件）：
- `settings-prefs.ts`：偏好/密钥文件读缓存（进程内，写路径主动失效）；`prefsDir` mkdir 只做一次；`loadPrefs` 一次读 secrets；`buildStatus` 接收已加载 prefs 避免重复读。
- `settings.ts`：GET/POST 路径把已加载 prefs 传给 `buildStatus`。
- `model-profile.ts` + `model-profile-cache.ts`：`savedProfileApplied` 缓存「启动 env + 已保存主模型档案」判定；`writeSavedMainProfile` 与任意 `savePrefs` 都清理该缓存，避免保存偏好后状态陈旧。

**一次纠错**：初版缓存用 `statSync` 做 mtime 校验，实测比不缓存**更慢**（缓存命中 5.75ms/次 vs 原 2.86ms/次）——Windows 上 statSync 对不存在文件比 readFileSync 还贵。改为纯内存缓存 + 写路径失效后，命中降到 0.006ms/次（**470 倍**）。另一次纠错：`savedProfileApplied` 的缓存曾漏掉 `savePrefs` 失效路径，审查发现后补独立缓存模块，由 `savePrefs` 与 `writeSavedMainProfile` 双向失效，回归测试为 `npm run test:model-profile-cache`。

端到端压测对照（`node tools/load-test.mjs --spawn --concurrency=100 --requests=3000`）：

| 指标 | 优化前 | 优化后 | 倍数 |
|---|---|---|---|
| RPS | 55.7 | **5976.1** | **107×** |
| p50 | 918.6ms | 14.7ms | 62× |
| p99 | 11504ms | **52.7ms** | **218×** |
| max | 12127ms | 55.8ms | 217× |
| 成功率 | 100% | 100% | — |

20 并发 prefs 对照：max **1032ms → 45ms（23×）**，延迟曲线从线性递增变平坦。

**回归验证**（对照 HEAD 基线，失败集完全一致，零新增失败）：
- `test:session` 37/37 全绿
- 类型检查 `tsc --noEmit -p services/api/tsconfig.json` 全绿
- `test:security` 16/20、`test:model-gate` 12/16、`eval` 60/78 —— 与 HEAD 基线**逐项相同**，由工作区既有的 `router.ts` 角色策略改动（删除 roles 检查）造成，非本次引入（已用 `git show HEAD:settings-prefs.ts` 对照实测确认）。

### 第三份专项审查补充（agent-runtime）

- **首 token 前的最大等待**：`core/loop.ts:41-49,120` 阻塞等完整规划模型流才发 `task.started`；`planner-model.ts:125,135` 的 `onDelta` 已实现但调用方没接。接通流式规划摘要可把「首字」从整段规划耗时降到首个规划 chunk，预计数百 ms～数秒。
- **落盘**：frames 中 token 已批量（正确）；非 token 事件每事件一次 `appendFileSync`（`task-runner.ts:135`），checkpoint 每步 2 次全量写（`execute.ts:55,93,123`），合计约 4–6 次同步写/步（10–50ms/步）。
- **重复计算**：每轮重建工具集 + schema stringify（`loop-step.ts:59-63`）、上下文/历史压缩（`context.ts:88-107`）。
- **新任务 checkpoint load**：`loop.ts:80` 对不存在文件仍做 existsSync/readFileSync，可跳过。

### P2 已做部分：`thinking.hint` 规划进度（体感，不改变规划物理耗时）

`agent-runtime/src/core/loop.ts` 的 `runTask` 与 `continueTask` 已接 `planWithModel` 的 `onDelta`：规划阶段节流发送 `thinking.hint`（最多 4/8 条、每 300ms 一条、preview 60 字）。用户不再盯空白等待；规划本身仍要等模型输出完整 JSON，端到端不因此变快。

验证：`tsc --noEmit -p agent-runtime/tsconfig.json` 全绿；`node tools/pi-loop-test.mjs` 13/13、`node tools/smoke-kernel.mjs` 11/11。另有既有 `tools/question-test.mjs` 1 项失败，非本次改动引入，未修。

### 剩余项状态

P1（广场/会话写放大）、P2 前端 token 批量化、P3/P4/P5 尚未实施：相关文件（`session/store.ts`、两端 `useAgentTask.ts`、`hooks.ts`）均有用户既有未提交改动，继续改动会与其在途工作交错。P0 的 107 倍 + P2 的规划提示已覆盖可安全落地的杠杆；其余项待用户 Worktree 隔离或在途改动落地后再做，避免破坏既有工作。

### 审计缓存试验（已回滚）

试过 `services/api/src/audit/store.ts` 进程内缓存：audit/usage 20 并发 min 3ms / p50 13ms / max 27ms，但 `audit.jsonl` 可能被多进程追加，缓存会陈旧；收益远小于引入的一致性风险，已按 HEAD 回滚，eval 失败集不变。eval 产物 `evals/report-latest.json` 也已恢复 HEAD。
