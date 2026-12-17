/**
 * 模型接口地址出站闸：拒绝非 http(s)、链路本地（云元数据 169.254.169.254）与未指定地址。
 * 本机/局域网模型服务（Ollama、内网网关）仍允许，故不套用赛事抓取那套「仅公网」规则。
 */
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

export async function checkProbeUrl(raw: string): Promise<string | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return '接口地址格式不正确';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return '接口地址只支持 http/https';
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) return '接口地址缺少主机名';
  if (host === 'metadata.google.internal' || host.endsWith('.internal')) return '接口地址不允许指向内部元数据域名';
  if (blockedV4(host) || blockedV6(host)) return '接口地址不允许指向链路本地或未指定地址';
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
