# services/api（本地服务层）

零依赖 Node 服务：只使用内置模块 + `agent-runtime` 内核。启动方式：

```bash
node services/api/src/server.ts
# 等价脚本：npm run dev:api
```

默认监听 `8787`，工作区为仓库根下的 `.superedu-workspace`（可用 `SUPEREDU_WORKSPACE` 覆盖）。

## 接口一览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/health` | 健康检查、当前模型、知识库统计 |
| GET | `/api/v1/tools` | 已注册工具与风险等级（设置页展示） |
| GET | `/api/v1/models` | 模型能力位与可用状态 |
| GET | `/api/v1/routes` | 路由自省，便于排查 |
| GET | `/api/v1/kb/bases` | 可见知识库（学生端仅 public） |
| GET | `/api/v1/kb/documents?baseId=` | 文档列表（含预览） |
| POST | `/api/v1/kb/documents` | 上传文本/Markdown 并立即可检索 |
| GET | `/api/v1/kb/search?q=&baseIds=&role=` | 检索（权限前置过滤） |
| POST | `/api/v1/tasks` | 提交任务，返回 taskId 与事件流地址 |
| GET | `/api/v1/tasks/:id` | 任务快照（计划、产物、待审批） |
| GET | `/api/v1/tasks/:id/stream` | SSE 事件流（支持 `Last-Event-ID` 续传） |
| POST | `/api/v1/tasks/:id/approvals/:approvalId` | 审批决定：approve / approve_session / reject / read_only |
| POST | `/api/v1/tasks/:id/cancel` | 取消任务 |
| GET | `/api/v1/artifacts` | 产物列表 |
| GET | `/api/v1/artifacts/:name/raw` | 产物原文（HTML 带 CSP sandbox 头） |

## 提交一个备课任务

```bash
curl -X POST http://localhost:8787/api/v1/tasks -H "Content-Type: application/json" -d "{\"platform\":\"teaching\",\"prompt\":\"为 Python 程序设计基础设计一节关于函数的教案，并生成配套课件\",\"kbBaseIds\":[\"kb-python\"]}"
# 然后订阅事件流：curl -N http://localhost:8787/api/v1/tasks/<taskId>/stream
```

## M2 阶段的已知边界（后续里程碑收敛）

- 无登录态：身份通过请求体字段传入，M4 起改由会话与令牌解析。
- CORS 放开（`Access-Control-Allow-Origin: *`）仅为本地联调，部署时收敛为同源。
- 知识库为词法检索（BM25），向量检索将作为同一接口的另一实现接入。
