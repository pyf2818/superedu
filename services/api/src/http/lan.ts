/**
 * 局域网访问口径：学校试点通常是「一台机器当服务器，教师机/学生机/管理机走交换机访问」，
 * 所以监听地址与「该把哪个网址发给老师」必须显式算出来，不能只打印 localhost 让人去猜。
 *
 * 默认监听 0.0.0.0（校内网可达）；要更收紧就设 SUPEREDU_HOST=127.0.0.1（只本机）。
 */
import { networkInterfaces } from 'node:os';

/** 本机的局域网 IPv4（排除回环与 169.254 自派地址；私网段排在前面，VPN 虚拟网卡排后面） */
export function lanIPv4(): string[] {
  const found: string[] = [];
  const nets = networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list ?? []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      if (net.address.startsWith('169.254.')) continue;
      if (!found.includes(net.address)) found.push(net.address);
    }
  }
  const isPrivate = (ip: string): boolean => {
    const parts = ip.split('.').map(Number);
    const a = parts[0] ?? 0;
    const b = parts[1] ?? 0;
    return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
  };
  // 学校机房真正能互通的通常是 192.168/10/172.16-31；VPN 与虚拟网卡（198.18 等）排到后面，避免发错网址
  return found.sort((x, y) => Number(isPrivate(y)) - Number(isPrivate(x)));
}

/** 监听地址：默认全网卡，便于同网段设备直接访问 */
export function listenHost(env: Record<string, string | undefined> = process.env): string {
  const raw = (env.SUPEREDU_HOST ?? '').trim();
  return raw || '0.0.0.0';
}

/** 只本机时才没有局域网地址可发 */
export function isLocalOnly(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

/** 给定端口应告知用户的两个地址：本机自测用 localhost，发给同事用局域网 IP */
export function accessUrls(port: number, env: Record<string, string | undefined> = process.env): string[] {
  const host = listenHost(env);
  const urls = ['http://localhost:' + port];
  if (!isLocalOnly(host)) for (const ip of lanIPv4()) urls.push('http://' + ip + ':' + port);
  return urls;
}

/** 起服务后统一打印：第一行给人看，第二行起可直接复制到浏览器 */
export function logAccess(tag: string, label: string, port: number, env: Record<string, string | undefined> = process.env): string[] {
  const urls = accessUrls(port, env);
  console.log('[' + tag + '] ' + label + ' → ' + urls[0]);
  for (const url of urls.slice(1)) console.log('[' + tag + ']   ' + label + '（局域网）→ ' + url);
  if (urls.length === 1) console.log('[' + tag + ']   当前只监听本机（SUPEREDU_HOST=' + listenHost(env) + '），其他机器访问不到');
  return urls;
}