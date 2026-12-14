/**
 * G3 自测：语义定位——模型说「填姓名」「点报名提交」，能不能落到对的那个控件上。
 *
 * 分两段：
 *  1. 纯快照单元：同名 / 同义词 / 带空格 / 全角 / 语序不同 / 角色不符 / 多候选 / 敏感字段 / 找不到；
 *  2. 真机：打开一个**故意改了文案**的夹具页（「姓 名」「班级名称」「报名信息提交」），只给语义目标，
 *     看能不能键入并点中——页面与服务端回报都留证据，证明不是靠 selector 硬匹配。
 */
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSnapshot, collectSnapshot } from '../agent-runtime/src/tools/browser/snapshot.ts';
import { diceCoefficient, locateBySnapshot, normalizeLabel } from '../agent-runtime/src/tools/gui/locate.ts';
import { validateAction } from '../agent-runtime/src/tools/gui/action-space.ts';
import { closeTarget, connectCdp, findBrowser, launchBrowser, openTarget } from '../agent-runtime/src/tools/browser/cdp.ts';
import { createCdpGuiDriver } from '../agent-runtime/src/tools/gui/cdp-driver.ts';

const checks = [];
function record(name, ok, detail = '') {
  checks.push({ name, ok });
  console.log('  ' + (ok ? '\u2713' : '\u2717') + ' ' + name + (detail ? '  — ' + detail : ''));
}

function snap(nodes) {
  return buildSnapshot(nodes, { generation: 1 });
}

console.log('\n[1] 归一化与相似度');
record('全角、空格、必填星号都被归一化', normalizeLabel('姓　名 *') === '姓名', normalizeLabel('姓　名 *'));
record('大小写不敏感', normalizeLabel('Name') === normalizeLabel('name'));
record('相同串相似度为 1', diceCoefficient('提交报名', '提交报名') === 1);
record('语序不同仍有较高相似度', diceCoefficient('报名表提交', '提交报名') >= 0.5, diceCoefficient('报名表提交', '提交报名').toFixed(2));
record('完全无关时为 0', diceCoefficient('提交报名', '学号') === 0);

console.log('\n[2] 语义定位：该命中的命中');
{
  const s = snap([
    { tag: 'label', name: '姓名', selector: 'label' },
    { tag: 'input', name: '姓名', selector: '#name', value: '', visible: true },
    { tag: 'input', name: '班级名称', selector: '#cls', value: '', visible: true },
    { tag: 'button', name: '报名信息提交', selector: '#save', visible: true },
  ]);
  const exact = locateBySnapshot(s, { label: '姓名', intent: 'type' });
  record('同名直接命中输入框', exact.ok && exact.hit.uid === 'g1-e2', exact.ok ? exact.hit.uid + ' ' + exact.hit.reason : exact.error);

  const synonym = locateBySnapshot(s, { label: '名字', intent: 'type' });
  record('同义词（名字→姓名）能命中', synonym.ok && synonym.hit.name === '姓名', synonym.ok ? synonym.hit.reason : synonym.error);

  const spaced = locateBySnapshot(s, { label: '姓 名', intent: 'type' });
  record('带空格写法仍命中', spaced.ok && spaced.hit.name === '姓名', spaced.ok ? spaced.hit.reason : spaced.error);

  const fullwidth = locateBySnapshot(s, { label: '姓　名', intent: 'type' });
  record('全角空格仍命中', fullwidth.ok && fullwidth.hit.name === '姓名', fullwidth.ok ? fullwidth.hit.reason : fullwidth.error);

  const reordered = locateBySnapshot(s, { label: '提交报名', intent: 'click' });
  record('语序不同（提交报名 vs 报名信息提交）仍能点中提交按钮', reordered.ok && reordered.hit.name === '报名信息提交', reordered.ok ? reordered.hit.name + ' / ' + reordered.hit.reason : reordered.error);

  const cls = locateBySnapshot(s, { label: '班级', intent: 'type' });
  record('简称命中全称（班级→班级名称）', cls.ok && cls.hit.name === '班级名称', cls.ok ? cls.hit.reason : cls.error);
}

console.log('\n[3] 语义定位：不该命中的不命中');
{
  const s = snap([
    { tag: 'input', name: '姓名', selector: '#name', value: '', visible: true },
    { tag: 'button', name: '提交', selector: '#a', visible: true },
    { tag: 'button', name: '提交', selector: '#b', visible: true },
    { tag: 'input', name: '登录密码', type: 'password', selector: '#pwd', value: 'x', visible: true },
    { tag: 'button', name: '发送验证码', selector: '#code', visible: true },
  ]);

  const wrongRole = locateBySnapshot(s, { label: '提交', intent: 'type' });
  record('想往按钮里键入会被角色过滤掉（no_match）', wrongRole.ok === false && wrongRole.error === 'no_match', wrongRole.ok ? '错误命中 ' + wrongRole.hit.name : wrongRole.error);

  const ambiguous = locateBySnapshot(s, { label: '提交', intent: 'click' });
  record('两个同名按钮 → ambiguous 并给出候选', ambiguous.ok === false && ambiguous.error === 'ambiguous' && ambiguous.candidates.length >= 2, ambiguous.ok ? '错误命中 ' + ambiguous.hit.uid : ambiguous.candidates.map((c) => c.uid).join(','));

  const sensitive = locateBySnapshot(s, { label: '密码', intent: 'type' });
  record('定位到口令框被红线拒绝（sensitive）', sensitive.ok === false && sensitive.error === 'sensitive', sensitive.ok ? '错误命中 ' + sensitive.hit.name : sensitive.error);

  const captcha = locateBySnapshot(s, { label: '验证码', intent: 'type' });
  record('验证码类不给代填', captcha.ok === false, captcha.ok ? '错误命中 ' + captcha.hit.name : captcha.error);

  const missing = locateBySnapshot(s, { label: '银行卡号', intent: 'type' });
  record('页面没有的目标报 no_match，不说「差不多就行」', missing.ok === false && missing.error === 'no_match', missing.error);

  const empty = locateBySnapshot(s, { label: '  ', intent: 'type' });
  record('空目标直接打回', empty.ok === false && empty.error === 'empty_target');
}

console.log('\n[4] 动作校验：uid 与 target 二选一');
{
  record('给 target 合法', validateAction({ name: 'type', target: '姓名', text: '小林' }).ok === true);
  record('给 uid 合法', validateAction({ name: 'click', uid: 'g1-e2' }).ok === true);
  record('都不给被打回', (() => { const r = validateAction({ name: 'click' }); return r.ok === false && r.error === 'uid_or_target_required:click'; })());
  record('都给了也行（uid 优先）', validateAction({ name: 'click', uid: 'g1-e2', target: '提交' }).ok === true);
  record('uid 格式错仍被打回', (() => { const r = validateAction({ name: 'click', uid: 'e2' }); return r.ok === false && r.error === 'uid_format:e2'; })());
}

console.log('\n[5] 真机：文案被改过的页面，只给语义目标');
{
  const hits = [];
  const site = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/hit') {
      hits.push(url.search);
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end([
      '<html><body><h2>报名登记</h2>',
      '<input id="name" placeholder="姓 名 *">',
      '<input id="cls" placeholder="班级名称">',
      '<button id="save">报名信息提交</button>',
      '<script>document.getElementById("save").addEventListener("click", () => {',
      '  fetch("/hit?name=" + encodeURIComponent(document.getElementById("name").value));',
      '  document.getElementById("save").remove();',
      '});</script></body></html>',
    ].join(''));
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const siteUrl = 'http://127.0.0.1:' + site.address().port + '/enroll';

  let browser = null;
  const profile = join(mkdtempSync(join(tmpdir(), 'gui-locate-')), 'profile');
  const binary = findBrowser(process.env);
  if (!binary) {
    record('真机语义定位（跳过：本机没有可驱动浏览器）', true);
  } else {
    try {
      browser = await launchBrowser({ profileDir: profile, binary });
      const target = await openTarget(browser.port, siteUrl);
      const session = await connectCdp(target.wsUrl);
      const driver = createCdpGuiDriver(session, { startGeneration: 1 });
      const observed = await driver.observe();
      const snapshot = await collectSnapshot(session, { generation: 1 });

      const nameHit = locateBySnapshot(snapshot, { label: '姓名', intent: 'type' });
      record('「姓 名 *」被识别为姓名输入框', nameHit.ok && nameHit.hit.name.includes('姓'), nameHit.ok ? nameHit.hit.name : nameHit.error);

      const typed = await driver.act({ name: 'type', target: '姓名', text: '小林' });
      const nameValue = await session.evalValue('document.getElementById("name").value');
      record('只给 target 也能键入成功', typed.ok === true && nameValue === '小林', typed.digest + ' / value=' + String(nameValue));

      const clsTyped = await driver.act({ name: 'type', target: '班级', text: '软件2301' });
      record('简称「班级」命中「班级名称」', clsTyped.ok === true, clsTyped.digest);

      const clicked = await driver.act({ name: 'click', target: '提交报名' });
      await new Promise((r) => setTimeout(r, 300));
      record('语序不同的「提交报名」点中了「报名信息提交」', clicked.ok === true, clicked.digest);
      record('页面真的发了请求（服务端收到）', hits.length === 1 && hits[0].includes('%E5%B0%8F%E6%9E%97'), JSON.stringify(hits[0] ?? ''));

      const miss = await driver.act({ name: 'click', target: '下载成绩单' });
      record('找不到就如实报错，不点错东西', miss.ok === false && miss.error === 'no_match', miss.digest);

      void observed;
      await closeTarget(browser.port, target.targetId);
      await browser.close();
    } catch (err) {
      record('真机语义定位', false, err instanceof Error ? err.message : String(err));
      if (browser) await browser.close().catch(() => {});
    } finally {
      site.close();
      try { if (existsSync(profile)) rmSync(profile, { recursive: true, force: true }); } catch { /* profile 可能仍被占用 */ }
    }
  }
}

const failed = checks.filter((c) => !c.ok);
console.log('\n结果：' + (checks.length - failed.length) + '/' + checks.length + ' 项通过');
if (failed.length) {
  for (const f of failed) console.log('  未通过：' + f.name);
  process.exit(1);
}