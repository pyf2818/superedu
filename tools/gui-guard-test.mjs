/**
 * GUI 通道的三条红线回归（M42）：白名单、审批、敏感字段都不能靠「模型自觉」。
 *
 * 这一组用假 CDP 会话做确定性验证，不依赖真实浏览器：
 *  1. navigate 只认站点白名单：名单外被拒（site_not_allowed），且真的没有发生导航；
 *  2. click/type 命中提交类控件被拒（needs_approval_submit），提交只能走 submit 动作；
 *  3. 用句柄 uid 往敏感字段键入被拒（sensitive），不给「绕过语义定位那一层」的口子。
 */
import { createCdpGuiDriver } from '../agent-runtime/src/tools/gui/cdp-driver.ts';

const checks = [];
function record(name, ok, detail = '') {
  checks.push({ name, ok });
  console.log('  ' + (ok ? '✓' : '✗') + ' ' + name + (detail ? '  — ' + detail : ''));
}

/** 假 CDP 会话：evalValue 按表达式分派，并记录实际执行过哪些页面脚本。
 *  注意分派顺序：动作脚本（el.click() / el.value =）必须先于文本读取（document.body）匹配，
 *  因为点击脚本里也带 innerText；提交成功后 URL 与页面文本要跟着变，回执三重校验才有 URL+文本两重证据。 */
function fakeSession(nodes) {
  const calls = [];
  let submitted = false;
  return {
    calls,
    async evalValue(expr) {
      calls.push(expr);
      if (expr.includes('querySelectorAll')) return nodes;
      if (expr.includes('readyState')) return 'complete';
      if (expr.includes('childElementCount')) return true;
      if (expr.includes('el.click()')) {
        if (expr.includes('#save')) submitted = true;
        return { ok: true, text: '已点击' };
      }
      if (expr.includes('el.value =')) return { ok: true, text: '已键入' };
      if (expr.includes('location.href')) return submitted ? 'http://127.0.0.1/enroll/done' : 'http://127.0.0.1/enroll';
      if (expr.includes('document.body')) return submitted ? '提交成功，回执编号 R-001' : '报名登记页';
      return true;
    },
  };
}

const ENROLL_NODES = [
  { tag: 'input', name: '姓名', selector: '#name', value: '', visible: true },
  { tag: 'input', name: '登录密码', type: 'password', selector: '#pwd', value: '', visible: true },
  { tag: 'input', name: '验证码', selector: '#captcha', value: '', visible: true },
  { tag: 'button', name: '提交报名', selector: '#save', visible: true },
  { tag: 'button', name: '返回上一步', selector: '#back', visible: true },
];

const SITE_RULES = [{ id: 'fixture', label: '夹具站点', host: '127.0.0.1', note: '测试', source: 'school' }];

function driverFor(nodes, opts = {}) {
  const session = fakeSession(nodes);
  const driver = createCdpGuiDriver(session, { startGeneration: 1, ...opts });
  return { session, driver };
}

console.log('\n[1] navigate：只认站点白名单');
{
  const { session, driver } = driverFor(ENROLL_NODES, { siteRules: SITE_RULES });
  const navigated = () => session.calls.some((expr) => expr.includes('location.href ='));

  const outside = await driver.act({ name: 'navigate', url: 'http://evil.example/steal' });
  record('白名单外站点被拒（site_not_allowed）', outside.ok === false && outside.error === 'site_not_allowed', outside.digest);
  record('被拒时摘要写明是白名单问题', /不在站点白名单内/.test(outside.digest), outside.digest);
  record('被拒时真的没有发生导航', !navigated());

  const inside = await driver.act({ name: 'navigate', url: 'http://127.0.0.1/enroll?from=gui' });
  record('白名单内站点正常导航', inside.ok === true && navigated(), inside.digest);

  const noRules = driverFor(ENROLL_NODES);
  const naked = await noRules.driver.act({ name: 'navigate', url: 'http://127.0.0.1/enroll' });
  record('未配置规则时导航一律拒绝（宁可不给能力）', naked.ok === false && naked.error === 'site_not_allowed', naked.digest);
  record('未配置规则时也没有导航', !noRules.session.calls.some((expr) => expr.includes('location.href =')));
}

console.log('\n[2] 提交类控件：click/type 不能绕过人工审批');
{
  const { session, driver } = driverFor(ENROLL_NODES, { siteRules: SITE_RULES });
  await driver.observe();
  const clicked = (uid) => session.calls.some((expr) => expr.includes('el.click()') && expr.includes('#' + uid));

  const byTarget = await driver.act({ name: 'click', target: '提交报名' });
  record('click + 语义目标命中提交按钮被拒（needs_approval_submit）', byTarget.ok === false && byTarget.error === 'needs_approval_submit', byTarget.digest);
  record('被拒时摘要提示改用 submit', /改用 submit/.test(byTarget.digest), byTarget.digest);

  const submitUid = 'g2-e4'; // ENROLL_NODES 第 4 项是「提交报名」
  const byUid = await driver.act({ name: 'click', uid: submitUid });
  record('click + 句柄命中提交按钮同样被拒', byUid.ok === false && byUid.error === 'needs_approval_submit', byUid.digest);
  record('提交按钮的点击真的没有执行', !clicked('save'));

  const typed = await driver.act({ name: 'type', uid: submitUid, text: '伪造' });
  record('type 到提交类控件也被拒', typed.ok === false && typed.error === 'needs_approval_submit', typed.digest);

  const submit = await driver.act({ name: 'submit', target: '提交报名' });
  record('submit 动作照常执行（走既有审批通道）', submit.ok === true && clicked('save'), submit.digest);

  const back = await driver.act({ name: 'click', target: '返回上一步' });
  record('普通按钮不受影响', back.ok === true, back.digest);
}

console.log('\n[3] 敏感字段：句柄路径也不代填');
{
  const { session, driver } = driverFor(ENROLL_NODES, { siteRules: SITE_RULES });
  await driver.observe();
  const typedInto = (sel) => session.calls.some((expr) => expr.includes('el.value =') && expr.includes(sel));

  const pwd = await driver.act({ name: 'type', uid: 'g2-e2', text: 'hunter2' });
  record('uid 指向口令框被拒（sensitive）', pwd.ok === false && pwd.error === 'sensitive', pwd.digest);
  record('口令框真的没有被填值', !typedInto('#pwd'));

  const captcha = await driver.act({ name: 'type', uid: 'g2-e3', text: '8899' });
  record('uid 指向验证码框被拒（sensitive）', captcha.ok === false && captcha.error === 'sensitive', captcha.digest);

  const name = await driver.act({ name: 'type', uid: 'g2-e1', text: '小林' });
  record('普通字段照常键入', name.ok === true && typedInto('#name'), name.digest);
}

const failed = checks.filter((c) => !c.ok);
console.log('\n结果：' + (checks.length - failed.length) + '/' + checks.length + ' 项通过');
if (failed.length) {
  for (const f of failed) console.log('  未通过：' + f.name);
  process.exit(1);
}
