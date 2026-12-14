# M23 落地说明：HTTPS 与反向代理生产化

> 一句话：证书配错就启动失败，绝不静默退回明文；HTTPS 下 Cookie 自带 `Secure`、响应自带 HSTS，反代形态也能正确判定。

## 一、原来缺什么

试点是「教师机 + 同网段明文 HTTP」，一旦对外发布就有三个硬缺口：

1. 没有 HTTPS 监听，只能靠前置 nginx 兜；
2. Cookie 只有 `HttpOnly; SameSite=Lax`，没有 `Secure`——明文链路上会话票据可被抓；
3. 没有 HSTS，浏览器第一次仍可能走 `http://`。

## 二、做了什么

| 能力 | 位置 | 行为 |
| --- | --- | --- |
| 读取证书 | `services/api/src/http/tls.ts` | `SUPEREDU_TLS_CERT_FILE` / `SUPEREDU_TLS_KEY_FILE`（或 `*_PEM` 直接给内容）；**只配一半直接抛错** |
| HTTPS 监听 | `services/api/src/server.ts` | 有证书就用 `https.createServer`，否则 `http.createServer`；启动日志明说当前是 https 还是明文试点 |
| 安全 Cookie | `services/api/src/http/identity.ts` | `sessionCookie(token, expiresAt, secure)`：加密链路才加 `Secure`，其余保持 `HttpOnly; SameSite=Lax` |
| 安全响应头 | `services/api/src/http/tls.ts` | 全局 `nosniff` + `Referrer-Policy: no-referrer`；HTTPS 时加 `Strict-Transport-Security: max-age=15552000; includeSubDomains`。**故意不加 `X-Frame-Options`**：产物预览要用 iframe |
| 反代信任 | `secureOf(req)` | 直连看 `socket.encrypted`；`SUPEREDU_TRUST_PROXY=1` 时才认 `X-Forwarded-Proto`，否则忽略（防伪造头） |

运维口径：

```bash
# 直连 HTTPS
set SUPEREDU_TLS_CERT_FILE=D:\certs\fullchain.pem
set SUPEREDU_TLS_KEY_FILE=D:\certs\privkey.pem
node services/api/src/server.ts

# 前置 nginx 终止 TLS
set SUPEREDU_TRUST_PROXY=1
# nginx: proxy_set_header X-Forwarded-Proto $scheme;
```

## 三、验证证据（`npm run test:tls`，17 项全通过）

本机 openssl 现场生成自签证书（`CN=localhost`，`SAN=IP:127.0.0.1`），全部走真实 TLS 握手：

1. 证书生成成功（`OPENSSL_CONF` 指向本机 openssl.cnf）。
2. **只给证书不给私钥 → 进程退出码 1，错误原文「HTTPS 只配了一半…（不允许静默降级为 HTTP）」**。
3. HTTPS 真链路：用自签 CA 完成握手 → `/api/v1/health` 200 → 下发 HSTS → 下发 `nosniff` 与 `referrer-policy` → 登录成功 → **Cookie 带 `Secure`（且仍 `HttpOnly; SameSite=Lax`）** → **同端口明文 HTTP 打不通**（`status=0`，证明确实是 TLS 监听）。
4. 明文试点对照：Cookie 不带 `Secure`、不下发 HSTS（否则浏览器根本不保存）。
5. 反代模式：`X-Forwarded-Proto: https` → Cookie 带 `Secure`；同服务收到 `http` → 不带。

回归：`smoke:api` 322/322、`auth-test` 52/52、`typecheck:core`、`check:arch`、`check:size`、`check:discipline` 全绿。

## 四、还没做的

1. **证书轮换/自动续期**：现在启动时读一次；换证要重启。生产建议由 nginx/证书管理器负责，服务只吃 `X-Forwarded-Proto`。
2. **CAS 协议**：OIDC 已完整（发现、JWKS 缓存、时钟偏移、`kid` 轮换），CAS 未实现——若学校只提供 CAS，需要新增一条适配器。
3. **会话存储外置**：会话目前落 `.data/auth.json`（散列票据，重启不丢），多实例部署需要换成 Redis/共享库；`AuthStore` 接口已经收口，替换点单一。
4. **HSTS 预加载（preload）与 `includeSubDomains` 的适用性**：校内若有明文子域，需要先清理再加。