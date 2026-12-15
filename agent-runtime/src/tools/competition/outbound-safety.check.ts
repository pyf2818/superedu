/**
 * SSRF 闸自检：npx tsx agent-runtime/src/tools/competition/outbound-safety.check.ts
 * 断言全部核心网段判定——改 outbound-safety.ts 后先跑这个。
 */
import { isOutboundSafe, isBlockedIpv4, isBlockedIpv6 } from './outbound-safety.ts';

const ok: Array<[string, string]> = [
  ['http://8.8.8.8/', '公网 v4'],
  ['http://1.1.1.1/x', '公网 v4'],
  ['http://[2001:4860:4860::8888]/', '公网 IPv6（Google）'],
  ['http://[::ffff:8.8.8.8]/', 'v4-mapped 公网'],
  ['https://example.com/', '域名走 DNS'],
];
const blocked: Array<[string, string]> = [
  ['http://127.0.0.1/', '环回 v4'],
  ['http://192.168.1.1/', '内网 v4'],
  ['http://10.0.0.1/', '内网 v4'],
  ['http://172.20.0.1/', '172.16/12'],
  ['http://169.254.169.254/latest/meta-data/', '云元数据'],
  ['http://0.0.0.0:80/', '保留 0/8'],
  ['http://[::1]/', '环回 v6'],
  ['http://[::ffff:192.168.1.1]/', 'v4-mapped 内网（WHATWG 转成 ::ffff:c0a8:101）'],
  ['http://[::192.168.1.1]/', 'v4-compatible 内网'],
  ['http://[::ffff:169.254.169.254]/', 'v4-mapped 元数据'],
  ['http://[fe80::1]/', '链路本地'],
  ['http://[fc00::1]/', '唯一本地'],
  ['http://localhost/', 'localhost'],
  ['http://internal.example.internal/', '.internal 后缀'],
  ['file:///etc/passwd', '非 http(s)'],
  ['gopher://127.0.0.1/', 'gopher'],
];
let failed = 0;
function assert(name: string, cond: boolean): void {
  if (!cond) { failed += 1; console.error('FAIL: ' + name); }
}

assert('isBlockedIpv4(127.0.0.1)', isBlockedIpv4('127.0.0.1'));
assert('!isBlockedIpv4(8.8.8.8)', !isBlockedIpv4('8.8.8.8'));
assert('isBlockedIpv6(::1)', isBlockedIpv6('::1'));
assert('isBlockedIpv6([::ffff:192.168.1.1] 方括号内嵌 v4)', isBlockedIpv6('[::ffff:192.168.1.1]'));
assert('!isBlockedIpv6(2001:4860:4860::8888)', !isBlockedIpv6('2001:4860:4860::8888'));

for (const [url, why] of ok) {
  const r = await isOutboundSafe(url);
  assert('放行 ' + why + ' (' + url + ')', r.ok === true);
}
for (const [url, why] of blocked) {
  const r = await isOutboundSafe(url);
  assert('拒绝 ' + why + ' (' + url + ')', r.ok === false);
}
if (failed) { console.error(failed + ' 断言失败'); process.exit(1); }
console.log('outbound-safety 自检通过：' + ok.length + ' 放行 + ' + blocked.length + ' 拒绝 + 6 单元断言');
