/**
 * 模型接口地址出站闸：拒绝非 http(s)、链路本地（云元数据 169.254.169.254）与未指定地址。
 * 本机/局域网模型服务（Ollama、内网网关）仍允许，故不套用赛事抓取那套「仅公网」规则。
 */
import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';

function blockedV4(ip: string): boolean {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  return p[0] === 0 || (p[0] === 169 && p[1] === 254);
}

function blockedV6(ip: string): boolean {
  const s = ip.toLowerCase().split('%')[0] ?? '';
  if (s === '::') return true;
  if (s.startsWith('fe80:') || s.startsWith('fe80::')) return true;
  return false;
}

export async function checkProbeUrl(raw: string, opts: { desktop?: boolean } = {}): Promise<string | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return '接口地址格式不正确';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return '接口地址只支持 http/https';
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  // 桌面本地服务常监听 0.0.0.0：它不是可路由目标，客户端应改走本机回环，不能因此放开云元数据。
  const localDesktop = opts.desktop && (host === '0.0.0.0' || host === '::');
  if (!host) return '接口地址缺少主机名';
  if (host === 'metadata.google.internal' || host.endsWith('.internal')) return '接口地址不允许指向内部元数据域名';
  // 字面量检查只对真 IP 生效：域名交给 DNS 解析后再查，否则 split('.').map(Number) 全得 NaN 误杀一切域名
  const literal = isIP(host);
  if (!localDesktop && literal && (literal === 4 ? blockedV4(host) : blockedV6(host))) {
    return '接口地址不允许指向链路本地或未指定地址';
  }
  if (localDesktop) return null;
  try {
    const list = await lookup(host, { all: true });
    for (const item of list) {
      if (item.family === 4 ? blockedV4(item.address) : blockedV6(item.address)) {
        return '接口地址解析到受限网段';
      }
    }
  } catch {
    /* DNS 解析失败交给 fetch 如实报错 */
  }
  return null;
}
