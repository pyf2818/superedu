# agent.md —— 工程纪律（可执行版）

这份文件不是倡议书：每条纪律都有编号，编号对应 `tools/check-discipline.mjs` 里的一次真实检查，
`npm run check:discipline` 跑不过就不能合并。**先约定，再写代码；没有检查的约定等于没约定。**

## D1 每个动作都要能被人看懂，也要有风险归属

- 一个工具进注册表，必须同时具备：中文说明（≥ 6 字）、参数说明、风险级（`policy/levels.ts`）。
- 未登记的工具按 L2 兜底，这是**故意**的保守值：宁可多问一次，也不要默默做了不可逆的事。
- 能力目录 `tools/catalog.ts` 是唯一事实来源，`/tools` 接口、前端能力面板、文档清单都从它取。

## D2 内核只通过事件总线说话

- `agent-runtime/src/core/**` 不允许 `console.*`。要让人看见，就发事件（`token` / `tool.start` / `tool.end` / `artifact.created`）。
- 理由很直白：日志只在服务器上，事件能到用户屏幕上；内核偷偷打印等于把信息埋掉。

## D3 门禁必须真的存在

- `package.json` 必须包含这些脚本：`typecheck`、`typecheck:core`、`lint`、`check:size`、`check:arch`、`smoke:api`、`test:pi`、`test:catalog`、`test:render`、`smoke:kernel`。
- 文档里承诺的门禁，脚本里没有 = 空头承诺；反过来，脚本存在但 CI 不跑 = 也没用。

## D4 源码里不得有明文凭据

- 口令、密钥、Token 一律不得以字面量出现；测试数据用环境变量或散列后的固定串。
- 用户口令只存加盐散列（`services/api/src/auth/password.ts`）；模型密钥只在服务端上行，永不下行。

## D5 欠账要可见，不许用 TODO 当设计文档

- 全仓 TODO/FIXME 上限 20 条；超了说明计划没写清，应当转成迭代项。
- 已完成的欠账请删除标记，不要留着"安慰性 TODO"。

## 与其它守卫的分工

- `check:arch`（R1–R7）：模块之间该怎么依赖。
- `check:size`：单文件体积上限，防止一个文件长成第二个 main。
- `check:discipline`（D1–D5）：人怎么用这套系统——可读、可审、可复现。