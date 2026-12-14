# M25 落地说明：Agent 能力补全（记忆 / 3D 课件 / 竞赛图鉴 / 生图）

本轮按「先补齐内核能力，再补三端业务面」的顺序推进，所有新增能力都遵守同一套规矩：
**不造假、不空转、不引不确定依赖**——没配置就明确报缺失，失败就把原因原样带回。

## 一、Agent 内核补全

### 1. 记忆系统（短期 / 长期 / 经验 / 进化）

| 层 | 文件 | 生命周期 | 关键设计 |
| --- | --- | --- | --- |
| 短期 | `agent-runtime/src/memory/short.ts` | 单次会话 | 字符预算 + 条数上限淘汰，`pinned` 条目不淘汰；`digest()` 只带最近内容进上下文 |
| 长期 | `agent-runtime/src/memory/long.ts` | 跨会话、按用户落盘 | JSONL 只追加；同 `key` 覆盖；删除落「墓碑行」，避免重载复活；写入前对 `sk-*`、`Bearer`、`password=` 做脱敏 |
| 经验 | `agent-runtime/src/memory/experience.ts` | 跨会话 | 任务结束记一条教训（签名 = 平台 + 意图 + 提示词关键词）；**同类 ≥2 次才沉淀建议**，一次失败不下结论 |
| 进化 | 同上 + `memory/index.ts` | 跨会话 | 建议带强度（次数 × 偏差率），每轮 `learn()` 对旧建议衰减 0.9，低于 0.1 淘汰，上限 40 条，避免老经验长期压新情况 |

注入与落盘只走一份数据：`memory/kernel.ts` 负责「按用户缓存 + 拼注入文本 + 任务结束沉淀」，
`memory.*` 工具用的是同一个目录（`stateRoot/.data/memory/<user>`），所以「agent 自己记住的」和「内核注入的」永远一致。

- 注入形态：项目记忆（文件事实）+ 长期记忆命中 + 同类任务经验 + 会话近况，超长按 1200 字符截断。
- 检索不是「假装语义检索」：中英分词（中文二元组 + 英文词）后按「命中权重 + 召回次数 + 新近度」排序，命中就是命中。
- 经验匹配用词面重叠度 + 强度兜底，匹配不到时给强度最高的通用经验，而不是一条都不提示。

### 2. 读写 / 修改 / 快速定位

- 已有：`fs.read` / `fs.write` / `fs.edit`（要求片段唯一命中，命中 0 或多处即拒绝，避免误改）。
- 新增：`fs.locate` —— 一次扫描同时匹配**文件名**与**内容正则**，返回文件、行号与片段，超过 2000 文件自动截断。
  目的是把「反复 glob/grep 试探」压成一次调用。

### 3. 子智能体（subagent）

沿用既有 `core/subagents.ts` 与 `Agent` 工具：四步以上任务自动分派，成员工具白名单由 `member.tools` 控制，
本轮未改协议，只在记忆沉淀里把子任务结果一并计入经验。

## 二、办公 Agent：文档处理 / 浏览器自动化 / 电脑控制

口径是「能用现成开源就不自己写」：

| 能力 | 本项目实现 | 开源参照（用途） | 为什么这样选 |
| --- | --- | --- | --- |
| 文档读写 | `tools/office/*`（zip/xml 层自研 docx/xlsx/pptx，pdf 文本抽取） | `docx`、`exceljs`、`pptxgenjs`、`mammoth`、`pdfjs-dist` | 只做「够用的一层」：无外部依赖、可离线打包、体积可控；需要复杂排版时按 `office/convert.ts` 的接口替换实现即可，不动上层 |
| 浏览器自动化 | `tools/browser/cdp.ts`（直连 Chrome DevTools Protocol，白名单 + 抓取留证） | Playwright、Puppeteer、`ChromeDevTools/chrome-devtools-mcp`、`browserbase/stagehand`、`Skyvern-AI/skyvern` | 直接用 CDP 免装运行时、复用用户已登录的真实浏览器；Playwright 的「选择器稳定性」与 Stagehand 的「自然语言动作」作为后续增强点 |
| 电脑控制 | `tools/computer/*`（屏幕观察 + 白名单 + 分步计划 + 人工确认） | GUI Agent 类项目（截图 → 坐标动作） | 高风险动作必须人确认（`computer.execute` 为 L3），只读观察与计划生成先行 |

> 结论：办公侧「自己写」的部分只限「协议层与证据层」（抓取留证、回执校验、白名单），
> 这些恰好是开源库不覆盖、且与合规强相关的部分；格式解析与浏览器驱动保持可替换。

## 三、教学 Agent：右侧可视化台 + 3D 互动课件

- 生成器：`tools/visual.ts` + `tools/visual3d/{spec,shell,scene}.ts`
  - 输入：Markdown 讲稿（`##` 章节、`-` 要点），无讲稿时给四段式默认框架，绝不空页；
  - 输出：**单文件 HTML**，three.js 走 importmap CDN，四种场景（几何 / 分子 / 轨道 / 流程）；
  - 交互：拖动旋转、滚轮缩放、自动旋转、线框、复位、热点标签（自行投影定位，不额外引 CSS2DRenderer）、章节联动、一键出 1 道自测题；
  - 兜底：CDN 不可达时自动切换为文字讲解（不白屏），这是离线机房必须项。
- 前端：`apps/teacher-web/src/features/teaching/components/VisualStage.vue`
  - 挂在教学页右侧抽屉顶部，直接 iframe 预览最新网页产物，可「新窗口打开」；
  - 两个一键指令：「生成 3D 互动课件」「补提问与小结」，点击即填入对话框，仍由同一个教学 Agent 执行。

## 四、竞赛 Agent：赛事图鉴

- 数据：`services/api/src/competition/hub/{types,data-a,data-b,index}.ts`，首批 10 项赛事，字段包括
  赛道、参赛资格、**需要交什么**、**评审看什么**、资料渠道、备赛与课件建议、官方入口、合规提示。
- 接口：`GET /api/v1/competition/hub`（支持 `q` / `level` / `track` 与分面统计）、`GET /api/v1/competition/hub/:id`。
- 前端：`competition/components/side/HubPanel.vue`，空态直接摊开图鉴，卡片展开即看全量清单，
  「让竞赛 Agent 按这套清单采集」把结构化条目拼成一条可执行指令，交给同一个 Agent 跑采集与时间轴。
- 事实边界：时间只写「通常月份」，页面固定提示「以组委会当年正式通知为准」；未确认官网的赛事留空并提示走学校渠道核对。

## 五、生图模型配置

- 协议：`ImageModelPref`（enabled / provider / model / baseUrl / size / hasKey / keyMasked），与对话模型并列但**密钥分开存**（`secrets['<uid>:image']`）。
- 后端：`routes/settings-image.ts`
  - `POST /settings/image-key`：只上行；长度 <8 或含空白直接拒绝；版本留档 `image.hasKey`；
  - `POST /settings/image-test`：只探测连通性，**不产生出图费用**；
  - `PATCH /settings/prefs`：尺寸收敛为 `WxH`（64 的倍数、边长 256–2048），不合法回落 `1024x1024`。
- 启动注入：`model-profile.ts` 在 `image.enabled` 且有 `baseUrl` 时注入 `SUPEREDU_IMAGE_*`，否则一个变量都不注入。
- 工具：`image.generate`（L2）——支持 OpenAI 兼容 `/images/generations` 与 SD WebUI `/sdapi/v1/txt2img`；
  ComfyUI 需要工作流 JSON，本轮**如实拒绝**并说明原因；未配置时返回「未配置生图模型」，绝不返回占位图。
- 前端：设置 → 模型与算力 → 生图模型（接入方式、模型名、地址、尺寸、开关、独立密钥、连通性测试）。

## 六、本轮自测与门禁

| 项目 | 结果 |
| --- | --- |
| `node tools/agent-memory-test.mjs` | 35/35 通过（短期淘汰、长期去重/墓碑/脱敏、经验≥2 次才出建议、衰减、工具入参与越界） |
| `node tools/hub-image-test.mjs` | 93/93 通过（图鉴 10 项字段完整性/唯一 id/检索与分面、生图偏好默认值/尺寸收敛/工具真实请求体） |
| `node tools/catalog-test.mjs` | 13/13 通过（新增 `fs.locate`/`memory.*`/`visual.build`/`image.generate` 均在目录与分级表内） |
| `node tools/cc-protocol-test.mjs` | 243/243 通过 |
| `node tools/smoke-api.mjs --spawn` | 322/322 通过 |
| `npm run typecheck:core` / `typecheck:teacher` / `typecheck:student` | 通过 |
| `node tools/check-file-size.mjs` / `check-arch.mjs` / `check-discipline.mjs` | 通过（体积上限内，D1 动作 33 个全部登记风险级） |

## 七、已知边界（下一轮再做）

1. 3D 课件的 three.js 依赖 CDN，纯离线环境只能走文字兜底；如需离线三维，应把 three.js 打到本地静态目录（体积代价约 600KB）。
2. 生图只覆盖 OpenAI 兼容与 SD WebUI；ComfyUI 工作流编排未做。
3. 赛事图鉴是「结构化常识 + 官网入口」，赛程节点仍需用采集工具抓官方通知，不能靠图鉴里的月份当报名时间。
4. 记忆检索是词面相关性，不含向量召回；语料上万条后应加索引或接向量库。