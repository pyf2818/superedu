# 教学工作站平台（superedu）

面向高职与高校的 AI 教学工作站：一个入口承载**教学 / 办公 / 比赛 / 助学**四类 Agent 平台，
教师端与学生端分离，附带用户广场与完整设置中心。

产品与研发总体设计见：

- `docs/教学工作站平台-产品设计研发方案.md`（主文档，13 章）
- `docs/教学工作站平台-产品设计研发方案.html`（带深浅主题的阅读版）
- `docs/架构与文件组织规范.md`（**工程红线**：文件体积上限、分层与依赖边界）
- `docs/M0-落地说明.md`（M0 交付、已验证结果）
- `docs/M1-落地说明.md`（**Agent 内核最小闭环**：事件协议、主循环、工具、审批、模型接入、接口契约、验证证据）
- `docs/M2-落地说明.md`（教学 Agent 与知识库权限过滤）
- `docs/M3-落地说明.md`（办公 Agent 表格链路与浏览器自动化接线）
- `docs/M4-落地说明.md`（**比赛 Agent 赛事信息中枢**：多源采集、证据化时间线、文件核验）
- `docs/M5-落地说明.md`（**用户广场与设置中心**：发布/点赞/评论/收藏/关注，外观/模型/通知/隐私，密钥只上行）
- `docs/M6-落地说明.md`（**资源与学习面**：知识库管理、产物中心、任务与空间、我的课堂，可见性只在服务端判定）
- `docs/M7-落地说明.md` / `docs/M7-落地说明-第二批.md`（电脑控制驾驶舱、审计与合规、成本看板）
- `docs/M8-落地说明.md` / `docs/M8-落地说明-第二批.md`（组织与成员、内容安全、学习报告对话知识点分布）
- `docs/设计目标完成度核对.md`（**对照方案第 1.6 / 11.3 节逐条判定**：已完成项、未完成项、本轮门禁与冒烟证据）

## 目录结构

```
superedu/
├── apps/            前端应用（教师端 / 学生端 / 管理端）
├── packages/        可复用包（design-tokens / ui / sdk）
├── agent-runtime/   Harness 智能体运行时（M1 起建设）
├── services/        后端业务服务（M1 起建设）
├── skills/          技能库（SKILL.md）
├── evals/           评测集与回归脚本
├── tools/           工程工具（令牌构建、文件体积守卫、脚手架生成器）
└── docs/            架构规范与产品文档
```

## 快速开始

```bash
npm install           # 单根安装（本项目不启用 workspaces，原因见 docs/M0-落地说明.md 第 5 节）
npm run tokens        # 由 tokens.json 生成 CSS 变量与 TS 类型（首次必须执行）
npm run dev:api       # 后端服务 http://127.0.0.1:8787（Agent 运行时与知识库）
npm run dev:teacher   # 教师端  http://localhost:5173（已代理 /api 到后端）
npm run dev:student   # 学生端  http://localhost:5174
npm run dev:admin     # 管理端  http://localhost:5175
```

教师端「教学 Agent」工作台需要后端在线：先 `npm run dev:api`，再 `npm run dev:teacher`。
未配置模型时使用内置离线脚本模型（界面与接口都会明确标注），只验证流程，不产生教学结论。

构建产物可离线预览：`npm run build:teacher` 后直接打开 `apps/teacher-web/dist/index.html`。

## 工程红线（每次提交前本地自检）

```bash
npm run check:size    # 单文件 ≤300 行 / ≤12KB，防止巨型文件
npm run check:arch    # 目录与分层边界、禁止跨 feature 直接引用
npm run lint          # ESLint（0 error 为红线）
npm run typecheck
npm run build
npm run smoke:api     # 端到端冒烟（Agent 全链路 + 权限 + 事件流）
```

规范细节：`docs/架构与文件组织规范.md`
