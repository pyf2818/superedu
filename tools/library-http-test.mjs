/** 资料库 HTTP 冒烟：登录后走真实接口，验证收藏/分组/回收站/搜索/链接 */
const BASE = 'http://127.0.0.1:8787';

async function login() {
  const res = await fetch(BASE + '/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account: 'zhang.teacher', password: 'Teach@2026' }),
  });
  if (!res.ok) throw new Error('登录失败 ' + res.status);
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

let cookie = '';
const get = async (path) => {
  const res = await fetch(BASE + path, { headers: { cookie } });
  return [res.status, await res.json()];
};
const post = async (path, body) => {
  const res = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) });
  return [res.status, await res.json()];
};

const fails = [];
const check = (name, ok, extra = '') => {
  process.stdout.write((ok ? '✓ ' : '✗ ') + name + (extra ? ' · ' + extra : '') + '\n');
  if (!ok) fails.push(name);
};

cookie = await login();
const list = await get('/api/v1/library?section=recent');

check('列表返回分区与计数', list[0] === 200 && typeof list[1].counts.all === 'number', 'items=' + list[1].items.length);

const created = await post('/api/v1/library/docs', { kind: 'sheet', name: '接口冒烟-成绩表.csv' });
check('新建多维表格', created[0] === 201, String(created[1].item?.name ?? created[1].error));
const id = created[1].item.id;

check('收藏', (await post('/api/v1/library/favorite', { id, favorite: true }))[0] === 200);
const favs = await get('/api/v1/library?section=favorite');
check('收藏分区能查到', favs[1].items.some((i) => i.id === id));

const mkGroup = await post('/api/v1/library/groups', { action: 'create', name: '接口冒烟组' });
check('建分组', [200, 201].includes(mkGroup[0]), String(mkGroup[0]));
check('归入分组', (await post('/api/v1/library/group', { id, group: '接口冒烟组' }))[0] === 200);
const grouped = await get('/api/v1/library?section=group&group=' + encodeURIComponent('接口冒烟组'));
check('分组分区能查到', grouped[1].items.some((i) => i.id === id));

const share = await post('/api/v1/library/share', { id, days: 1 });
check('生成对外链接', share[0] === 201 && Boolean(share[1].token));
const shared = await fetch(BASE + '/api/v1/library/shared/' + share[1].token);
check('链接可只读打开', shared.status === 200, String(shared.status));
const revoke = await post('/api/v1/library/share/revoke', { token: share[1].token });
check('撤销链接', revoke[0] === 200);
const afterRevoke = await fetch(BASE + '/api/v1/library/shared/' + share[1].token);
check('撤销后链接失效', [400, 403, 404, 410].includes(afterRevoke.status), String(afterRevoke.status));

check('移入回收站', (await post('/api/v1/library/trash', { id }))[0] === 200);
const trashInfo = await get('/api/v1/library?section=trash');
check('回收站能查到', trashInfo[1].items.some((i) => i.id === id));
check('还原', (await post('/api/v1/library/restore', { id }))[0] === 200);
const back = await get('/api/v1/library?q=' + encodeURIComponent('接口冒烟-成绩表'));
check('还原后回到列表', back[1].items.some((i) => i.id === id));

const purge = await post('/api/v1/library/purge', { id });
check('彻底删除（只有回收站里的才允许）', [400, 404, 409].includes(purge[0]), String(purge[0]));
check('上传拒绝路径跳转', (await post('/api/v1/library/upload', { name: '../逃逸.csv', text: 'a,b\n1,2\n' }))[0] === 400);
check('非法 id 被拒', [400, 404].includes((await post('/api/v1/library/favorite', { id: 'artifacts:../x.md', favorite: true }))[0]));

const leaked = await fetch(BASE + '/api/v1/library?section=recent');
check('未登录不能列表', leaked.status === 401, String(leaked.status));

// 冒烟自己清场：把造出来的表彻底删掉、测试分组删掉，别把演示工作区越跑越脏
await post('/api/v1/library/trash', { id });
await post('/api/v1/library/purge', { id });
await post('/api/v1/library/groups', { action: 'delete', name: '接口冒烟组' });

if (fails.length) {
  process.stderr.write('\n✗ 资料库 HTTP 冒烟失败 ' + fails.length + ' 项：' + fails.join('、'));
  process.exit(1);
}
console.log('\n✓ 资料库 HTTP 冒烟通过');