# 部署说明（P0-4 私有化部署包）

> 本目录提供「不依赖外网、不依赖第三方中间件」的单机部署方式：一个启动器拉起接口与三端静态站点。
> 已实测的部分写清命令与结果；未实测的（Docker 镜像）在文末如实标注，请以现场环境复验为准。

## 一、三种形态怎么选

| 形态 | 适用 | 做法 |
| --- | --- | --- |
| **单机 / 私有化** | 校内一台服务器，师生内网访问 | 解压离线包 → `node deploy/start.mjs`（或 `npm run serve`） |
| **容器化** | 已有 K8s / Docker 平台，需要统一运维 | `docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build` |
| **公有云 / 专属** | 对外试点、需要弹性 | 同一镜像上云；模型走院内网关或云厂商 OpenAI 兼容接口，密钥只放环境变量或设置页 |

三端是静态产物 + 同源 `/api` 代理，所以**不需要为三端各配域名，也不需要放开 CORS**。生产环境要做的只有一件事：在前面加一层 HTTPS 反向代理（Nginx / 网关），并把 Cookie 改成 `Secure`。

## 二、离线包从哪来

```bash
npm run build                 # 三端构建产物（缺 dist 打包会直接失败）
node tools/package-deploy.mjs # 生成 deploy/dist/superedu-<版本>-<日期>.zip + .sha256
```

包内结构：

```
superedu-0.1.0-<日期>/
├── services/ agent-runtime/ packages/    # 接口与内核源码（Node 原生类型擦除，直接跑 .ts，无需编译）
├── apps/{teacher,student,admin}-web/dist # 三端构建产物
├── tools/serve-dist.mjs                  # 静态托管 + /api 反向代理
├── deploy/{start.mjs,Dockerfile,docker-compose.yml,.env.example,README.md}
├── docs/                                 # 方案、里程碑落地说明、手册、评测报告
└── SHA256SUMS.txt                        # 逐文件 SHA-256，交付时可按清单复算
```

## 三、单机部署（已实测）

前置：**Node ≥ 22.6**（本项目用 Node 原生类型擦除直接执行 `.ts`，不产出编译产物）；无需 `npm install`，运行时零第三方依赖。

```bash
# 1. 校验包完整性
#    在包外按 SHA-256 复算，与 .zip.sha256 比对
certutil -hashfile superedu-0.1.0-<日期>.zip SHA256

# 2. 解压并配置
#    复制 deploy/.env.example 为 deploy/.env，按现场改端口、工作区、模型地址

# 3. 启动（接口 8787 / 教师端 5181 / 学生端 5182 / 管理端 5183）
node deploy/start.mjs
```

工作区（`SUPEREDU_WORKSPACE`）里放的是**全部业务数据**：知识库、题库与作答、广场、审计、产物、浏览器通道证据、设置与版本历史、账号与会话。备份就备份这个目录。

**实测记录（本轮真实执行）**：把打好的 zip 解到干净目录、用独立端口（9787/9581/9582/9583）与临时工作区启动 → `/api/v1/health` 200、教师端/学生端/管理端首页均 200、账号口令登录 200、匿名读知识库 401（认证闸门有效）。

## 四、容器化部署

```bash
cp deploy/.env.example deploy/.env     # 按现场修改
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
docker compose -f deploy/docker-compose.yml logs -f superedu
```

- 镜像为多阶段构建：构建阶段 `npm install && npm run build`，运行阶段只带源码与 dist，**不带 node_modules**。
- 数据卷 `superedu-data` 挂到容器 `/data`，即 `SUPEREDU_WORKSPACE`。
- 健康检查：容器内 `fetch /api/v1/health`。

> **未实测声明**：本轮本机 Docker 守护进程未运行（`docker build` 报无法连接 `dockerDesktopLinuxEngine`），因此镜像构建与 compose 起服**没有跑通验证**。Dockerfile 与 compose 文件是按已验证的单机形态写的，请在具备 Docker 的环境执行一次 `up --build` 后再对外承诺。

## 五、模型接入

| 场景 | 配置 |
| --- | --- |
| 先跑通流程（离线） | 不配任何模型变量 → 使用「离线脚本模型」，页面与产物齐全，但**不产生教学结论**（界面与接口都会如实标注） |
| 院内网关 / 私有化模型 | `SUPEREDU_MODEL_BASE_URL`（OpenAI 兼容 /chat/completions）、`SUPEREDU_MODEL_NAME`、`SUPEREDU_MODEL_API_KEY`；本地部署模型加 `SUPEREDU_MODEL_KIND=local` |
| 教师在设置页自填 | 设置中心填接口地址与密钥，密钥只上行、只回掩码；落盘在 `.data/prefs/secrets.json`，不进版本历史、不随回滚恢复 |

## 六、上线前必须补齐的（当前边界）

1. **HTTPS**：现在默认 HTTP，Cookie 未加 `Secure`；对外必须先套一层 TLS 反向代理。
2. **统一身份认证**：当前是本地账号口令（已加盐散列、限速锁定、会话限额 5 个、12 小时滑动续期）；接学校 CAS/OIDC 才能免二次登录。
3. **会话与数据存储**：账号、会话、业务数据都是本地 JSON 落盘，适合单机；多实例/高并发需换 Redis + 数据库，并重新评估锁与并发写。
4. **离线模型**：如需完全断网，需要把模型权重与推理服务一并纳入离线包（当前包只含应用层）。
5. **备份与升级**：升级前停服、整目录备份工作区；当前没有在线迁移脚本。