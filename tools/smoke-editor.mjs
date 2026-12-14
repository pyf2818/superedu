/** 右侧文件编辑器接口冒烟：登录 → 写入样例 → 读 → 改 → 再读；断言只看接口事实 */
const BASE = 'http://127.0.0.1:8787/api/v1';
let cookie = '';

async function call(path, init = {}) {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}), ...(init.headers || {}) },
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body };
}

const results = [];
function ok(name, cond, detail = '') {
  results.push({ name, pass: Boolean(cond) });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
}

const login = await call('/auth/login', { method: 'POST', body: JSON.stringify({ account: 'zhang.teacher', password: 'Teach@2026' }) });
ok('教师登录', login.status === 200, 'status=' + login.status);

const upload = await call('/inputs/files', {
  method: 'POST',
  body: JSON.stringify({ name: 'editor-sample.csv', text: '班级,姓名,总分\n计应1班,张三,88\n计应1班,李四,92\n' }),
});
ok('准备 CSV 样例', upload.status === 200 || upload.status === 201, 'status=' + upload.status);

const list = await call('/docs');
ok('文件清单可读', list.status === 200 && Array.isArray(list.body.items), 'count=' + (list.body.items?.length ?? -1));

const readCsv = await call('/docs/item?name=' + encodeURIComponent('editor-sample.csv'));
ok('读 CSV 得到二维表', readCsv.status === 200 && readCsv.body.item.kind === 'sheet' && Array.isArray(readCsv.body.item.grid),
  'kind=' + readCsv.body.item?.kind + ' rows=' + readCsv.body.item?.grid?.length);

const savedCsv = await call('/docs/save', {
  method: 'POST',
  body: JSON.stringify({ name: 'editor-sample.csv', grid: [['班级', '姓名', '总分'], ['计应1班', '张三', '95'], ['计应2班', '王五', '77']] }),
});
ok('保存 CSV 成功', savedCsv.status === 200, 'status=' + savedCsv.status);

const reread = await call('/docs/item?name=' + encodeURIComponent('editor-sample.csv'));
ok('写回内容生效', reread.body.item?.grid?.[1]?.[2] === '95', '单元格=' + reread.body.item?.grid?.[1]?.[2]);

const exp = await call('/artifacts/export', { method: 'POST', body: JSON.stringify({ source: 'editor-sample.csv', format: 'xlsx', title: '编辑器样例' }) });
ok('导出 xlsx 供编辑', exp.status === 200, 'status=' + exp.status + ' ' + (exp.body.message || ''));

if (exp.status === 200) {
  const name = exp.body.item.name;
  const xlsx = await call('/docs/item?name=' + encodeURIComponent(name));
  ok('读 xlsx 得到网格', xlsx.status === 200 && xlsx.body.item.kind === 'sheet' && (xlsx.body.item.grid?.length ?? 0) >= 3,
    'rows=' + xlsx.body.item?.grid?.length);
  const grid = xlsx.body.item.grid;
  const rows = grid.length;
  grid[rows - 1][0] = 'EDITED-ROUNDTRIP';
  const saveXlsx = await call('/docs/save', { method: 'POST', body: JSON.stringify({ name, grid }) });
  ok('保存 xlsx 成功', saveXlsx.status === 200, 'bytes=' + saveXlsx.body.item?.size);
  const after = await call('/docs/item?name=' + encodeURIComponent(name));
  const flat = (after.body.item?.grid ?? []).flat();
  ok('xlsx 写回生效', flat.includes('EDITED-ROUNDTRIP'), '行数=' + (after.body.item?.grid?.length ?? 0));
}

const bad = await call('/docs/save', { method: 'POST', body: JSON.stringify({ name: '../../etc/passwd', text: 'x' }) });
ok('路径穿越被拒', bad.status === 400 || bad.status === 404, 'status=' + bad.status);

const passed = results.filter((r) => r.pass).length;
console.log('\n' + passed + '/' + results.length + ' 通过');
if (passed !== results.length) process.exitCode = 1;