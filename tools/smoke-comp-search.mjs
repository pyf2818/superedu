/** 联网检索接口冒烟：真打公网搜索页，断言只认返回结构，不美化结果 */
const BASE = 'http://127.0.0.1:8787/api/v1';

const login = await fetch(BASE + '/auth/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ account: 'zhang.teacher', password: 'Teach@2026' }),
});
const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
console.log('login', login.status);

const res = await fetch(BASE + '/competition/search', {
  method: 'POST',
  headers: { 'content-type': 'application/json', cookie },
  body: JSON.stringify({ query: '全国职业院校技能大赛 赛程' }),
});
const body = await res.json();
console.log('search', res.status, 'hits=' + (body.hits?.length ?? 0));
for (const hit of (body.hits ?? []).slice(0, 5)) {
  console.log('-', hit.official ? '[官方域名]' : '[第三方]', hit.host, '|', hit.title.slice(0, 40));
}
const bad = await fetch(BASE + '/competition/search', {
  method: 'POST',
  headers: { 'content-type': 'application/json', cookie },
  body: JSON.stringify({ query: 'a' }),
});
console.log('短检索词被拒', bad.status === 400);
if (!(body.hits?.length > 0)) process.exitCode = 1;