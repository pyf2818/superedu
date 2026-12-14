# superedu 项目长期记忆（curated）

## 工程红线（每次交付必跑）
```
npm run check:size    # 单文件 ≤300 行 / ≤12288 字节，超限必须拆，不许加白名单
npm run check:arch    # R1–R7：跨应用/跨 feature/深链/目录堆积/内核反向依赖/前端平面化
npm run lint          # 0 error 为红线（warning 不拦）
npm run typecheck:core && npm run typecheck   # 内核 + 三端
npm run build         # 三端
npm run smoke:api     # 端到端，基线 322/322
```
样式拆分用既有约定 `<style scoped src="./x.css">`（先例：`agent-thread.css`、`settings.css`）。
feature 目录直接文件数 >6 且无子目录会触发 R5。

## 架构事实（容易踩的）
- **会话（连续追问）已落地（M29）**：`POST /api/v1/sessions` + `/sessions/:id/messages`，
  服务端把会话前文作为 `TaskInput.history` 交给内核 → `buildContext` 把它放在 system 与当前问题之间，
  **模型看到的是原生多轮消息链**。前端「拼提示词」的过渡方案已删除。
  注意：每轮仍是独立任务（各自重新规划步骤），任务级续跑（`runAgentLoopContinue`）仍未暴露。
- `TaskInput.history` 只收 `user`/`assistant` 两类：上一轮的 tool 消息带过去只会污染上下文。
- 事件流晚挂不会漏事件：事件总线 `subscribe(taskId, listener, sinceSeq=0)` 会重放已产生的帧。
- `useAgentTask` 的 `start()` 必先 `reset()`（单任务状态机）；接已在跑的任务要用新增的 `attach(taskId, model)`。
- **Router 只认方法白名单**：`services/api/src/http/router.ts` 的 `createRouter` 需显式提供方法；
  守卫按「非 GET/HEAD/OPTIONS 即写操作」判定（`readonly.ts` / `guest.ts`），新增方法默认对只读账号与游客关闭。
- **产物类型口径**：`page.build` → `courseware`；`visual.build` → `animation`。两者别混。
- `useAgentTask()` 是工厂（每次调用独立 reactive state），多轮对话靠多实例 + `v-for`，不必改共享 transcript 内核。

## V2 方案执行进度
方案：《教学工作站平台 v2.0 重构与成熟化产品设计研发方案》，5 个 Phase。
本项目工作区长期处于**大批量未提交状态**（M14–M28 增量），动手前必须先核对现状，别基于旧审计改代码。

- Phase 2（设计系统 + 融合工作台）第一批已完成（2026-12-15）：
  双主题令牌已就位；外壳组件提到 `packages/ui/src/shell/`；教师端骨架已是 V2 形态；
  学生端收敛为统一「助学 Studio」（删 home/tutor/visual 三页）；学生端竞赛页接上真实数据。
- 未做：练习与错题仍独立成页（做题状态机，非对话）；学生端侧栏无「最近会话」（Studio 不支持按 taskId 恢复）。

## 环境注意
- E 盘写保护已解除（2026-10-25 实测），Write/Edit/bash 直写均正常。
- 构建时 vite 清空 `dist/assets` 若超过 50 个文件，会被 WorkBuddy 批量删除守卫拦下（报 SAFE_DELETE_BULK_CONFIRM_REQUIRED），
  与代码无关；先清掉旧产物再构建即可。
