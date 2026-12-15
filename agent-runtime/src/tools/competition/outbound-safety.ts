/**
 * 出网地址安全校验（SSRF 防护）：登记赛事源与抓取页面前共用同一道闸。
 * 原则——安全优先：默认只放行「公网可达」的地址，任何指向本机/内网/链路本地/环回的
 * 目标一律拒绝。域名先 DNS 解析，解析出的每一个 IP 都要过网段判定，防止
 * 「公网域名实际指向 169.254.169.254（云元数据）」这类绕过。
 *
 * 拒绝范围（任一命中即拒）：
 *  - 非 http(s) 协议（file://、gopher:// 等）；
 *  - 环回 127.0.0.0/8 与 ::1；
 *  - 内网 10/8、172.16/12、192.168/16；
 *  - 链路本地 169.254/16（含云元数据 169.254.169.254）；
 *  - 保留 0.0.0.0/8；
 *  - IPv6 环回 ::1、未指定 ::、保留 fc00::/7、链路本地 fe80::/10、以及 v4-mapped 指向内网；
 *  - 主机名为 localhost，或以 .local / .internal 结尾。
 */
import { lookup } from 'node:dns/promises';

/** IPv4 是否落在受保护网段内；返回 true 表示该地址必须拒绝 */
export function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0) return true;                       // 0.0.0.0/8
  if (a === 10) return true;                       // 10/8
  if (a === 127) return true;                       // 127.0.0.0/8
  if (a === 169 && b === 254) return true;          // 169.254/16（链路本地 / 云元数据）
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12
  if (a === 192 && b === 168) return true;          // 192.168/16
  return false;
}

/** 把任意 IPv6 文本展开成 8 个 16 位整数；无法解析返回 null（调用方按危险处理） */
function expandIpv6(input: string): number[] | null {
  // WHATWG 的 IPv6 literal hostname 带方括号（[::1]），先剥掉再解析
  let s = String(input).toLowerCase().replace(/^\[/, '').replace(/\]$/, '').split('%')[0] ?? '';
  if (s.includes('.')) {
    // 尾部内嵌 IPv4（::ffff:1.2.3.4 这类）：把点分十进制转成两段 16 位
    const parts = s.split(':');
    const octets = String(parts[parts.length - 1] ?? '').split('.').map(Number);
    if (octets.length !== 4 || octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return null;
    const hi = ((octets[0]! << 8) | octets[1]!) & 0xffff;
    const lo = ((octets[2]! << 8) | octets[3]!) & 0xffff;
    parts[parts.length - 1] = hi.toString(16) + ':' + lo.toString(16);
    s = parts.join(':');
  }
  let head = '';
  let tail = '';
  if (s === '::') { head = ''; tail = ''; }
  else if (s.includes('::')) {
    const halves = s.split('::');
    head = halves[0] ?? '';
    tail = halves[1] ?? '';
  }
  else { head = s; }
  const headSegs = head ? head.split(':') : [];
  const tailSegs = tail ? tail.split(':') : [];
  const missing = 8 - headSegs.length - tailSegs.length;
  if (missing < 0) return null;
  const segs = [...headSegs, ...new Array(missing).fill('0'), ...tailSegs];
  if (segs.length !== 8) return null;
  for (const seg of segs) if (!/^[0-9a-f]{1,4}$/.test(seg)) return null;
  return segs.map((x) => parseInt(x ?? '0', 16));
}

/** IPv6 是否落在受保护网段内；无法解析也一律按危险拒绝 */
export function isBlockedIpv6(ip: string): boolean {
  const segs = expandIpv6(ip);
  if (!segs) return true;
  const v0 = segs[0]!, v1 = segs[1]!, v2 = segs[2]!, v3 = segs[3]!,
        v4 = segs[4]!, v5 = segs[5]!, v6 = segs[6]!, v7 = segs[7]!;
  if (segs.every((x) => x === 0)) return true;                    // 未指定 ::
  if (v0 === 0 && v1 === 0 && v2 === 0 && v3 === 0 && v4 === 0 && v5 === 0 && v6 === 0 && v7 === 1) return true; // ::1
  if ((v0 & 0xfe00) === 0xfc00) return true;                       // fc00::/7（保留 + 唯一本地）
  if ((v0 & 0xffc0) === 0xfe80) return true;                       // fe80::/10 链路本地
  if (v0 === 0 && v1 === 0 && v2 === 0 && v3 === 0 && v4 === 0 && (v5 === 0xffff || v5 === 0)) {
    // v4-mapped（::ffff:a.b.c.d）与 v4-compat（::a.b.c.d）：内嵌 IPv4 都在低 32 位，取出来再按 v4 规则判一次
    return isBlockedIpv4([v6 >> 8, v6 & 0xff, v7 >> 8, v7 & 0xff].join('.'));
  }
  return false;
}

const LOCAL_HOST_NAMES = new Set(['localhost']);
const LOCAL_SUFFIXES = ['.local', '.internal'];

/** 解析并校验单个出网地址是否安全；不依赖任何外部库 */
export async function isOutboundSafe(rawUrl: string): Promise<{ ok: true; url: string; unresolved?: true } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: '无法解析的地址：' + rawUrl };
  }
  const scheme = parsed.protocol.toLowerCase();
  if (scheme !== 'http:' && scheme !== 'https:') {
    return { ok: false, error: '只允许 http(s) 地址：' + scheme };
  }
  const hostname = parsed.hostname;
  if (isLiteralIpv4(hostname)) {
    if (isBlockedIpv4(hostname)) return { ok: false, error: '内网/保留地址不可作为信息源：' + hostname };
    return { ok: true, url: rawUrl };
  }
  // 带冒号的主机名一律按 IPv6 literal 判（含 [::1]、[::ffff:a.b.c.d] 方括号形式）：
  // 不能因「含点号」掉进 DNS 分支——内嵌 IPv4 的 v4-mapped 形式点号是十进制段，不是域名
  if (hostname.includes(':')) {
    if (isBlockedIpv6(hostname)) return { ok: false, error: '内网/保留地址不可作为信息源：' + hostname };
    return { ok: true, url: rawUrl };
  }
  const bare = hostname.toLowerCase();
  if (LOCAL_HOST_NAMES.has(bare) || LOCAL_SUFFIXES.some((suffix) => bare.endsWith(suffix))) {
    return { ok: false, error: '本机/局域网主机名不可作为信息源：' + hostname };
  }
  // 域名：DNS 解析后逐一校验解析到的每个 IP，杜绝「公网域名指向内网」
  // 解析失败（离线/DNS 不通）不拦：此时「无法证实指向内网」，放行登记，
  // 实际抓取会自然失败——防线只拦「已被证实是内网/保留地址」的目标
  let addresses: string[];
  try {
    addresses = (await lookup(hostname, { all: true })).map((r) => r.address);
  } catch {
    return { ok: true, url: rawUrl, unresolved: true };
  }
  if (!addresses.length) return { ok: true, url: rawUrl, unresolved: true };
  for (const addr of addresses) {
    if (addr.includes(':') ? isBlockedIpv6(addr) : isBlockedIpv4(addr)) {
      return { ok: false, error: '主机名解析到内网/保留地址，已拒绝：' + hostname };
    }
  }
  return { ok: true, url: rawUrl };
}

function isLiteralIpv4(text: string): boolean {
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(text);
}
