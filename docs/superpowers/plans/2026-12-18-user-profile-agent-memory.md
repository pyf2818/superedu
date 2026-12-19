# 用户画像与 Agent 真实记忆 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复设置交互与模型配置限制，让用户画像、Agent 灵魂、经验、记忆真实持久化并注入运行时。

**Architecture:** 用户画像挂现有账号偏好，Agent 档案按 userId + platform 存服务端；内核统一装配画像、灵魂、相关记忆。现有头像与档案抽屉保留，替换 localStorage 数据源。

**Tech Stack:** TypeScript、Vue 3、Node.js 原生 HTTP、JSON 文件存储、node:test。

**Spec:** 本轮已确认需求：画像可编辑且注入；头像打开灵魂/设定/经验/记忆；密钥不限长度与空白；桌面本地模型地址可用。

## Global Constraints

- 不改角色权限、审批与高风险动作红线。
- 密钥原文不下行；画像不含口令、令牌等敏感信息，并限长。
- 普通服务端继续封锁云元数据；桌面版仅对本机模型放开未指定地址。
- 不修改无关 WIP，不提交、不推送。

## Review Focus

- 画像关闭后不得进入模型上下文。
- 用户 A 不得读取用户 B 的画像或 Agent 档案。
- Agent study 与 teaching 的灵魂、经验、记忆互不串用。
- 空白密钥与非空短密钥行为一致：仅空值不保存。
- 0.0.0.0 桌面归一化到 127.0.0.1，169.254.169.254 仍拒绝。

### Task 1: 设置页与模型配置修复

**Files:**
- Modify: `packages/ui/src/settings/settings.css`
- Modify: `services/api/src/routes/settings-url-guard.ts`
- Modify: `services/api/src/routes/settings-providers.ts`
- Modify: `services/api/src/routes/settings.ts`
- Modify: `services/api/src/routes/settings-image.ts`
- Modify: `packages/ui/src/settings/sections/ProviderAddDialog.vue`
- Test: `tools/settings-regression-test.mjs`

- [ ] 用浏览器复现并记录设置页根节点高度、点击目标与覆盖层。
- [ ] 修正独立路由根高度为 `100dvh`，保留滚动布局。
- [ ] 添加短密钥、含空白密钥、空密钥回归检查。
- [ ] 去掉密钥长度与空白限制，保存原文；空值维持未设置语义。
- [ ] 添加桌面 `0.0.0.0` 归一化、云元数据拒绝、普通服务限制不变测试。
- [ ] 运行设置回归与浏览器交互验证。

### Task 2: 用户画像记录与注入

**Files:**
- Modify: `packages/sdk/src/settings.ts`
- Modify: `packages/sdk/src/auth.ts`
- Modify: `services/api/src/routes/settings-prefs.ts`
- Modify: `services/api/src/routes/settings.ts`
- Modify: `services/api/src/auth/register.ts`
- Modify: `services/api/src/routes/auth.ts`
- Modify: `packages/ui/src/auth/AuthCard.vue`
- Modify: `packages/ui/src/settings/SettingsWindow.vue`
- Create: `packages/ui/src/settings/sections/ProfileSection.vue`
- Test: `tools/profile-test.mjs`

**Interfaces:**
- `UserProfile { courses: string; fields: string; interests: string; goals: string; bio: string }`
- `UserPrefs.profile: { enabled: boolean } & UserProfile`
- `RegisterInput.profile?: UserProfile`
- `MemoryHub.compose(userId, prompt, stateRoot, platform)` 返回含用户画像、Agent 灵魂与记忆的文本。

- [ ] 写注册画像、画像修改、关闭注入、越权访问失败测试。
- [ ] 注册页增加选填画像，按角色调整课程文案。
- [ ] 偏好新增默认画像与兼容旧文件合并。
- [ ] 设置新增“我的画像”，支持编辑、保存、总开关。
- [ ] 服务端限长并清洗控制字符，不接收前端声明角色。
- [ ] 内核在 compose 装配画像；关闭时不注入。

### Task 3: Agent 灵魂、经验、记忆服务端化

**Files:**
- Create: `services/api/src/routes/agent-minds.ts`
- Modify: `services/api/src/app.ts`
- Create: `packages/sdk/src/agent-minds.ts`
- Modify: `packages/sdk/src/index.ts`
- Modify: `agent-runtime/src/memory/kernel.ts`
- Modify: `agent-runtime/src/task-runner.ts`
- Modify: `packages/ui/src/agent/agent-mind.ts`
- Modify: `packages/ui/src/agent/AgentMindDrawer.vue`
- Test: `tools/agent-mind-test.mjs`

**Interfaces:**
- `GET/PUT /api/v1/agent-minds/:platform`
- `DELETE /api/v1/agent-minds/:platform/memories/:id`
- `GET /api/v1/agent-minds/:platform/context`
- 档案含 `soul.enabled`、`role/style/boundary`、`experiences[]`、`memories[]`；注入文本可按平台重建。

- [ ] 写按用户/Agent 隔离、保存灵魂、删除记忆、经验展示与注入预览测试。
- [ ] 实现服务端档案存储，保留现有技能/工作流结构。
- [ ] 前端切到 SDK，保留旧本机档案首次导入能力。
- [ ] 档案新增经验列表、记忆列表与删除、实际注入预览。
- [ ] 内核读取相同档案并装配上下文，不注入空内容。

### Task 4: 全量验证与独立审查

- [ ] 运行 `npm run typecheck:core && npm run typecheck`。
- [ ] 运行 `npm run build`。
- [ ] 运行 `npm run smoke:api` 与画像、Agent 档案、设置回归。
- [ ] 运行 `node tools/eval-runner.mjs --spawn`，恢复评测产物。
- [ ] 浏览器验证设置、注册画像、头像档案、桌面地址提示。
- [ ] 独立 code review 修复重要问题后复测。
