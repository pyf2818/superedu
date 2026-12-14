/**
 * 传输层安全：HTTPS 直连与反向代理两种形态都要能工作。
 *
 * 为什么需要这一层：试点时是「教师机 + 同网段 HTTP」，一旦对外就必须 HTTPS，
 * 而 HTTPS 下 Cookie 必须带 Secure、并给浏览器 HSTS——这些不能靠运维口头约定，得由服务自己保证。
 * 证书只从环境变量或文件读，不落仓库、不进日志。
 */
import { existsSync, readFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import type { TLSSocket } from 'node:tls';

export interface TlsMaterial {
  key: string;
  cert: string;
  /** 证书来源（文件路径或 "inline"），只用于启动日志，不含私钥内容 */
  source: string;
}

function readPem(inline: string | undefined, file: string | undefined, label: string): { pem: string; source: string } | null {
  if (inline && inline.trim()) return { pem: inline.trim() + '\n', source: 'inline' };
  if (file && file.trim()) {
    const path = file.trim();
    if (!existsSync(path)) throw new Error(label + ' 文件不存在：' + path);
    return { pem: readFileSync(path, 'utf8'), source: path };
  }
  return null;
}

/**
 * 读证书：两个都给才算开启 HTTPS；只给一个视为配置错误（宁可启动失败，也不要静默降级成 HTTP）。
 * 返回 undefined 表示「本次以 HTTP 运行」。
 */
export function tlsFromEnv(env: Record<string, string | undefined>): TlsMaterial | undefined {
  const key = readPem(env.SUPEREDU_TLS_KEY_PEM, env.SUPEREDU_TLS_KEY_FILE, 'HTTPS 私钥');
  const cert = readPem(env.SUPEREDU_TLS_CERT_PEM, env.SUPEREDU_TLS_CERT_FILE, 'HTTPS 证书');
  if (!key && !cert) return undefined;
  if (!key || !cert) {
    throw new Error('HTTPS 只配了一半：SUPEREDU_TLS_KEY_* 与 SUPEREDU_TLS_CERT_* 必须同时提供（不允许静默降级为 HTTP）');
  }
  return { key: key.pem, cert: cert.pem, source: key.source + ' + ' + cert.source };
}

/** 本次请求是否走加密链路：直连看 socket，反代看 X-Forwarded-Proto（需显式信任代理） */
export function secureOf(req: IncomingMessage, env: Record<string, string | undefined> = process.env): boolean {
  const socket = req.socket as Partial<TLSSocket>;
  if (socket.encrypted === true) return true;
  if (env.SUPEREDU_TRUST_PROXY !== '1') return false;
  const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]?.trim().toLowerCase();
  return proto === 'https';
}

export function isTlsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean((env.SUPEREDU_TLS_KEY_FILE || env.SUPEREDU_TLS_KEY_PEM) && (env.SUPEREDU_TLS_CERT_FILE || env.SUPEREDU_TLS_CERT_PEM));
}

/** 安全响应头：只加「不会破坏产物预览」的那几项，X-Frame-Options 故意不加（预览要用 iframe） */
export function applySecurityHeaders(secure: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };
  if (secure) headers['Strict-Transport-Security'] = 'max-age=15552000; includeSubDomains';
  return headers;
}