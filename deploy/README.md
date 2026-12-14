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
5. **备份与升级**：升级前停服、整目录备份工作区；当前没有在线迁移脚本。## 七、校园局域网部署（学校试点的默认形态）

结论先说：**一台机器当服务器，教师机/学生机/管理机在同一网段直接用浏览器访问，不需要 nginx、不需要域名、不需要公网。**
启动器默认监听 `0.0.0.0`（全网卡），并在启动日志里直接打印可以发给老师的局域网地址。

### 7.1 三步上线

```bash
# 0) 服务器机器：固定内网 IP（例如 10.1.148.189），关掉休眠
# 1) 复制配置
copy deploy\.env.example deploy\.env
# 2) 启动（接口 8787 / 教师端 5181 / 学生端 5182 / 管理端 5183）
node deploy\start.mjs
```

启动日志会给成这样（真实输出，IP 按现场）：

```
[superedu-api] 接口 → http://localhost:8787
[superedu-api]   接口（局域网）→ http://10.1.148.189:8787
[superedu-api] 监听地址：0.0.0.0（全网卡）
[superedu] 教师端 → http://localhost:5181
[superedu]   教师端（局域网）→ http://10.1.148.189:5181
[superedu] 把上面的「局域网」地址发给老师与学生；本机端口未放行时先在防火墙放行 TCP 8787/5181/5182/5183
```

发给老师的就一句：`http://10.1.148.189:5181`；学生端 `:5182`；管理端 `:5183`。

### 7.2 必须放行的端口（Windows）

```powershell
# 以管理员身份执行一次即可；只对私网放行，不要对公网开
New-NetFirewallRule -DisplayName "Superedu LAN" -Direction Inbound -Protocol TCP `
  -LocalPort 8787,5181,5182,5183 -Action Allow -Profile Private,Domain
```

放行后用**另一台机器**验证（不要只在服务器本机看）：

```powershell
curl http://10.1.148.189:8787/api/v1/health
```

### 7.3 地址与监听口径

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `SUPEREDU_HOST` | `0.0.0.0` | 全网卡监听（校内可达）；设 `127.0.0.1` 则只有本机能访问 |
| `SUPEREDU_PORT` / `_TEACHER_PORT` / `_STUDENT_PORT` / `_ADMIN_PORT` | 8787 / 5181 / 5182 / 5183 | 端口冲突时改这里，防火墙规则同步改 |
| `SUPEREDU_LAN` | 空 | 仅开发期：设 `1` 时 `vite` 开发服务器也监听全网卡（默认只本机） |

局域网地址的枚举规则：取本机所有非回环 IPv4，排除 `169.254.*` 自派地址，**私网段（192.168 / 10 / 172.16–31）排在前面**，
VPN 与虚拟网卡（如 `198.18.*`）排在后面——避免把 VPN 地址发出去让老师连不上。

### 7.4 局域网下的安全口径（不是等 HTTPS 再补）

1. **登录仍然必须**：三端都是登录闸门，未登录访问 `/api/v1/anything` 一律 401（自测里有这条断言）。
2. **会话 Cookie**：内网 HTTP 下 `Secure` 不能开（开了浏览器不发送），当前按 HTTP 试点；
   一旦上 HTTPS（内网反代或学校证书），把 `Secure` 与 `SameSite` 一起收紧是必做项，见第八节。
3. **不要把 8787 直接对公网暴露**：接口没有 WAF，也没有做公网限流；对外只能走学校统一入口 + 反代。
4. **多台服务器不要共用同一工作区目录**：会话与数据都落工作区 JSON，单机试点可以，多实例必须换共享存储（见第八节）。

### 7.5 常见故障对照

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 服务器本机能开、其他机器打不开 | 防火墙未放行，或 `SUPEREDU_HOST=127.0.0.1` | 按 7.2 放行；检查启动日志的「监听地址」行 |
| 打开是空白页 | 用的 `file://` 或直接开 index.html | 必须通过 5181/5182/5183 的 HTTP 地址访问 |
| 页面能开但接口 502 | 接口进程没起来 | 看 `[superedu] 接口未在 30 秒内就绪` 提示与端口占用 |
| 浏览器通道卡在启动 | 上次异常退出残留无头 Edge 占着 `.channel/profile` | 结束残留 `msedge.exe` 后重试（`withBrowserLock` 只防并发，不防进程残留） |
| 时间显示差几分钟 / 登录票刚过期就被拒 | 服务器与 IdP 时钟漂移 | 服务器开 NTP；OIDC 验票有 60 秒容忍 |

### 7.6 已验证到什么程度（`npm run test:lan`，19 项全通过）

| 断言 | 结果 |
| --- | --- |
| 默认监听 `0.0.0.0`、`SUPEREDU_HOST` 可收紧 | ✓ |
| 只本机模式不误报局域网地址 | ✓ |
| **用本机局域网 IP 请求 `/api/v1/health` 成功** | ✓ `http://10.1.148.189:<port>` |
| 局域网访问仍受认证约束（未登录 401） | ✓ |
| **用局域网 IP 打开静态站点首页** | ✓ 夹具页内容命中 |
| **同源 `/api` 代理在局域网下通** | ✓ 返回真实模型口径 |
| 启动日志确实打印了局域网地址 | ✓ 接口与站点都有 |
| `SUPEREDU_HOST=127.0.0.1` 时局域网 IP 连不上（符合预期） | ✓ |

> 说明：这台机器上的 `10.1.148.189` 是开发机内网地址；学校现场换成服务器实际地址即可，命令与断言完全一致。