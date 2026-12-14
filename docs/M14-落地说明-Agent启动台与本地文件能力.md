# M14 · Agent 启动台与本地文件能力

## 1. 参考设计与落地位置

参考稿是一屏「深色舞台 + 大输入卡片 + 底部状态 chips + 四条建议」的 Agent 客户端。落地后：

| 参考元素 | 本项目实现 |
| --- | --- |
| 深色艺术底、暖色光晕 | `AgentStage.vue` 的三层渐变 + `stage__art` 光晕（纯 CSS，无图片依赖） |
| 品牌头图 + 名称锁定 | `stage__avatar` + `stage__name`，右上角 Agent 切换（教学 / 办公 / 竞赛 / 通用） |
| 大输入卡片 | `AgentComposer.vue`：圆角 18、半透明 + 模糊、聚焦描边 |
| 底部 chips（本机 / 模型 / 分支 / 完全访问 / 模式） | `本机 · <工作区>`、当前模型、`工作区可写 / 只读`（真实生效） |
| 右侧建议列表 | `suggestions`：点一下填进输入框，焦点回到输入框，用户可再改 |
| 左下角身份卡 | 保留原 `AppShell` 的账号卡，不改导航骨架 |

出现位置：

- 首页 `HomeView`：四个 Agent 共用一个舞台，切换只换身份、话术、建议与落地页。
- 教学 `TeachingView`、办公 `OfficeView`、竞赛 `AgentPanel`：页首舞台即唯一入口，执行区（计划 / 审批 / 轨迹 / 产物）接在下面；任务开始后舞台自动进入 compact 态。
- 从首页带 `?prompt=` 进来时，指令预填进输入框，不自动提交。

## 2. 为什么 chips 里没有「完全访问」

`sandbox` 只有三档：`read-only` / `workspace-write` / `full-access`，而运行时只对 `read-only` 做拒绝写入，`full-access` 与 `workspace-write` 行为一致（都锁在工作区内）。所以界面只暴露两档真值：**工作区可写**与**只读**，不写一个做不到的「完全访问」。chips 的 tooltip 与展开面板都把「越界由沙箱拦截」写清楚。

## 3. 本机文件能力

`agent-runtime/src/tools/fs.ts`：`fs.list` / `fs.read` / `fs.write` / `fs.edit`，全部走 `createSandbox(root, mode)`：

- `fs.list`：默认 2 级、最多 200 条、跳过点文件；返回 `{path,type,size}`，先看清目录再读。
- `fs.read`：返回字符数、行数、前 1000 字预览。
- `fs.write`：自动 `mkdir -p` 父目录（此前的坑：写 `docs/notice.md` 因目录不存在直接抛 `ENOENT`），失败也返回结构化错误而不是崩出工具层。
- `fs.edit`：按原文片段替换，**必须唯一命中**：0 命中 → `not_found`，多命中 → `ambiguous`，两种情况文件都不动。

沙箱仍然只允许工作区内路径：`../escape.txt` 这类越界直接拒绝；`read-only` 下任何写入都拒绝。

## 4. 验证

- `node tools/fs-tools-test.mjs`：18 项全通过（落盘、就地改、0/多命中拒绝、列目录、读回、越界、只读），断言只看磁盘事实。
- 真机跑通：教学 Agent 5/5 步（`kb.search` 命中 5 条证据 → `doc.write` → `page.build` → 自检）产出 `courseware-*.html`；竞赛 Agent 4/4 步（`comp.sources` → `comp.collect` → `comp.timeline`）产出 `timeline-*.md`，失败的源按源报告原因。
- `npm run typecheck:teacher`、`npm run typecheck:core`、`check:size`、`check:arch`、`check:discipline` 全绿。

## 5. 设计取舍

- 建议点击只填不发：真实任务动辄十几步、会写文件，误触成本高。
- 舞台与执行区共用一个知识库选择（`kbBaseIds` 提到页面持有），避免「在下面勾了库、在上面提交却没带上」。
- 舞台用固定深色，不跟随主题反转：它是产品识别区；页面其余部分仍走 `data-theme` 明暗切换。