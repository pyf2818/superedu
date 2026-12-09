# agent-runtime（Agent 内核）

本目录是**四大平台共用的智能体内核**：教学、办公、比赛、助学四个 Agent 只在「技能集 + 工具白名单 + 提示词分层 + 策略」上不同，循环本身完全共用。

## 1. 主循环做了什么（`src/core/loop.ts`）

```
计划（planner）→ 上下文装配（context）→ 模型流式输出（models）
      → 工具执行（tools，含权限分级与人工审批）→ 产物验证（verifier）→ 检查点（checkpoint）
```

- **新增能力只允许注册工具**，主循环内不得出现业务分支。
- 每一步结束落检查点，中断后可从 `cursor` 续跑（长任务不丢工作）。
- 模型自述「已完成」不作为交付依据，必须通过 `verifyArtifact` 检查。

## 2. 五个子系统与文件对应关系

| 子系统 | 文件 | 关键约束 |
| --- | --- | --- |
| 指令分层 | `core/context.ts` + `memory/files.ts` | 平台规范 → 项目记忆（文件即记忆）→ 任务简述 → 检索证据 → 历史 |
| 上下文工程 | `core/context.ts` | 令牌预算内保留「首条 + 最近若干条」，中间部分剪枝为摘要 |
| 工具 | `src/tools/**` | 一切能力必须实现 `ToolSpec`；新增工具 = 新增文件 + 注册一行 |
| 权限与安全 | `policy/levels.ts`、`policy/sandbox.ts`、`policy/approval.ts` | L0–L4 分级；L3 必须人工确认；L4 永久拦截；所有文件读写落在工作区内 |
| 反馈与验证 | `core/verifier.ts` | 产物结构、内容、占位符三类检查 |

## 3. 模型接入：按能力位，不按厂商

| 能力位 | 典型用途 | 可挂载 |
| --- | --- | --- |
| `reasoning.long` | 学情分析、教学设计推理 | 本地大参数模型 / 云端长上下文模型 |
| `code.generation` | 课件网页、动画生成 | 代码能力强的模型（本地或云端） |
| `doc.office` | 教案、通知、表格 | 通用模型 |
| `fast.chat` | 检索、路由、快问快答 | 小参数本地模型（可零成本常驻） |

配置外部模型（OpenAI 兼容协议，含 Ollama / vLLM / 校内网关）：

```bash
set SUPEREDU_MODEL_BASE_URL=http://localhost:11434/v1
set SUPEREDU_MODEL_NAME=qwen2.5:14b
set SUPEREDU_MODEL_API_KEY=ollama
set SUPEREDU_MODEL_CAPS=reasoning.long,doc.office,fast.chat
```

未配置时自动回退到 `models/scripted.ts`（**离线脚本模型**：确定性、可回归，仅用于打通流程与评测，不产生教学结论）。

## 4. 沙箱与工作区

```
<workspaceRoot>/
├── artifacts/   产物（课件 HTML、教案 MD）
├── uploads/     用户上传资料
├── .tasks/      检查点（每步落盘）
└── .data/       事件与审计日志（JSONL，可回放）
```

`read-only` 模式下所有写入会被拒绝；`workspace-write` 允许写入工作区内；跨工作区/系统目录一律拒绝。
