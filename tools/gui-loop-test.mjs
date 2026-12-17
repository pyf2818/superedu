/**
 * G1/G2 自测：观察序列化（句柄 + 脱敏 + 截断 + 代次失效）与单步决策循环（预算/重复/审批/失败上限）。
 *
 * 最后一段用真实 Edge 打开一个夹具页做快照——证明「文本 + 句柄」不是拿假数据拼出来的：
 * 隐藏按钮不出现在快照里、口令框的值不会进文本、提交按钮有自己的句柄。
 */
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSnapshot, collectSnapshot, resolveUid } from '../agent-runtime/src/tools/browser/snapshot.ts';
import { GUI_ACTIONS, actionPrompt, actionSignature, specOf, validateAction } from '../agent-runtime/src/tools/gui/action-space.ts';
import { runGuiLoop } from '../agent-runtime/src/core/gui-loop.ts';
import { closeTarget, connectCdp, findBrowser, launchBrowser, openTarget } from '../agent-runtime/src/tools/browser/cdp.ts';
import { createCdpGuiDriver } from '../agent-runtime/src/tools/gui/cdp-driver.ts';

const checks = [];
function record(name, ok, detail = '') {
  checks.push({ name, ok });
  console.log('  ' + (ok ? '\u2713' : '\u2717') + ' ' + name + (detail ? '  — ' + detail : ''));
}

console.log('\n[1] 观察序列化：句柄 / 脱敏 / 隐藏 / 截断 / 代次');
{
  const nodes = [
    { tag: 'input', name: '姓名', selector: '#name', value: '小林', visible: true },
    { tag: 'input', name: '口令', type: 'password', selector: '#pwd', value: 'Teach@2026', visible: true },
    { tag: 'input', name: '验证码', selector: '#captcha', value: '8899', visible: true },
    { tag: 'button', name: '提交报名', selector: '#submit', visible: true },
    { tag: 'button', name: '隐藏按钮', selector: '#hidden', visible: false },
  ];
  const snap = buildSnapshot(nodes, { generation: 1 });
  record('句柄按顺序编号', snap.entries.map((e) => e.uid).join(',') === 'g1-e1,g1-e2,g1-e3,g1-e4', snap.entries.map((e) => e.uid).join(','));
  record('可见元素进入快照、隐藏元素被丢弃', snap.entries.length === 4 && snap.droppedHidden === 1, 'entries=' + snap.entries.length + ' hidden=' + snap.droppedHidden);
  record('口令值不进文本（留占位）', !snap.text.includes('Teach@2026') && snap.text.includes('[已隐藏]'));
  record('验证码值同样不进入文本', !snap.text.includes('8899'));
  record('普通字段值可以进文本（便于核对）', snap.text.includes('小林'));
  record('文本是可读的行格式', /\[g1-e1\] input "姓名"/.test(snap.text), snap.text.split('\n')[0]);

  const many = Array.from({ length: 60 }, (_, i) => ({ tag: 'button', name: '按钮' + i, selector: '#b' + i, visible: true }));
  const cut = buildSnapshot(many, { generation: 2, maxChars: 300 });
  record('超长快照被截断并明确标注', cut.truncated && cut.text.includes('已截断'), 'chars=' + cut.chars + ' entries=' + cut.entries.length);

  const next = buildSnapshot(nodes, { generation: 3 });
  record('上一代句柄判为 stale_handle', resolveUid(next, 'g1-e1').error === 'stale_handle');
  record('不存在的句柄判为 unknown_handle', resolveUid(next, 'g3-e99').error === 'unknown_handle');
  record('本代句柄可解析到选择器', resolveUid(next, 'g3-e4').ok && resolveUid(next, 'g3-e4').entry.selector === '#submit');
}

console.log('\n[2] 动作空间：声明式一张表');
{
  record('动作表 8 个动作', GUI_ACTIONS.length === 8, GUI_ACTIONS.map((a) => a.name).join(','));
  const prompt = actionPrompt();
  record('提示词由动作表生成（含全部动作名）', GUI_ACTIONS.every((a) => prompt.includes(a.name)));
  record('提示词写明只能用快照句柄与 stale_handle 规则', prompt.includes('g3-e2') && prompt.includes('stale_handle'));
  record('click 既不给 uid 也不给 target 被打回', validateAction({ name: 'click' }).error === 'uid_or_target_required:click');
  record('给语义 target 也合法（G3 定位）', validateAction({ name: 'click', target: '提交' }).ok === true);
  record('uid 格式不合法被打回', validateAction({ name: 'click', uid: 'e1' }).error === 'uid_format:e1');
  record('未知动作被打回', validateAction({ name: 'explode' }).error === 'unknown_action:explode');
  record('合法 click 通过', validateAction({ name: 'click', uid: 'g1-e2' }).ok === true);
  record('submit 被标记必须人工确认', specOf('submit').requiresApproval === true && specOf('submit').risk === 'L3', specOf('submit').risk);
  record('动作指纹含参数（用于重复检测）', actionSignature({ name: 'click', uid: 'g1-e2' }) === 'click|g1-e2|||');
  record('指纹区分 uid 与 target（同一目标两种写法不算重复）',
    actionSignature({ name: 'click', uid: 'g1-e2' }) !== actionSignature({ name: 'click', target: '提交' }));
}

console.log('\n[3] 单步决策循环：预算 / 重复 / 审批 / 失败上限');
{
  function makeDriver() {
    const calls = [];
    let observed = 0;
    return {
      calls,
      get observed() { return observed; },
      async observe() { observed += 1; return { text: '页面 ' + observed, generation: observed }; },
      async act(action) { calls.push(action); return { ok: true, digest: 'done:' + action.name }; },
    };
  }
  function scripted(list) {
    let i = 0;
    return async () => list[Math.min(i++, list.length - 1)];
  }

  const d1 = makeDriver();
  const o1 = await runGuiLoop({
    goal: '填表', driver: d1,
    decide: scripted([{ name: 'click', uid: 'g1-e1' }, { name: 'type', uid: 'g2-e2', text: '小林' }, { name: 'finish', reason: '填完' }]),
  });
  record('正常三步走完（点击→键入→收尾）', o1.status === 'completed' && d1.calls.length === 2, o1.status + ' steps=' + o1.steps);
  record('历史里每步都留了结果摘要', o1.history.length === 3 && o1.history[0].includes('done:click'), o1.history[0]);

  const d2 = makeDriver();
  const o2 = await runGuiLoop({ goal: 'x', driver: d2, decide: scripted([{ name: 'click', uid: 'g1-e1' }]) });
  record('连续两次相同动作判定卡住', o2.status === 'repeated' && d2.calls.length === 1, o2.status + ' steps=' + o2.steps);

  const d3 = makeDriver();
  let toggle = 0;
  const o3 = await runGuiLoop({ goal: 'x', driver: d3, budget: 3, decide: async () => ({ name: 'scroll', text: ++toggle % 2 ? 'down' : 'up' }) });
  record('预算用完即停（不无限硬试）', o3.status === 'budget_exhausted' && o3.steps === 3, o3.status + ' steps=' + o3.steps);

  const d4 = makeDriver();
  const o4 = await runGuiLoop({ goal: 'x', driver: d4, decide: scripted([{ name: 'submit', uid: 'g1-e1' }]) });
  record('没有审批函数时 L3 动作被拒', o4.status === 'denied' && d4.calls.length === 0, o4.status);

  const d5 = makeDriver();
  const o5 = await runGuiLoop({
    goal: 'x', driver: d5, approve: async () => true,
    decide: scripted([{ name: 'submit', uid: 'g1-e1' }, { name: 'finish', reason: '已提交' }]),
  });
  record('审批通过后 L3 才真正执行', o5.status === 'completed' && d5.calls.length === 1, o5.status);

  const failing = { calls: [], async observe() { return { text: 'p', generation: 1 }; }, async act(a) { failing.calls.push(a); return { ok: false, digest: '失败', error: 'click_failed' }; } };
  let i = 0;
  const o6 = await runGuiLoop({ goal: 'x', driver: failing, decide: async () => ({ name: 'click', uid: 'g1-e' + (++i) }) });
  record('连续失败 3 次即停并报告原因', o6.status === 'failed' && failing.calls.length === 3, o6.status + ' / ' + o6.summary);

  const d7 = makeDriver();
  const events = [];
  await runGuiLoop({ goal: 'x', driver: d7, decide: scripted([{ name: 'click', uid: 'g1-e1' }, { name: 'finish' }]), onEvent: (e) => events.push(e.type) });
  record('事件流齐全（step + finish）', events.includes('gui.step') && events.includes('gui.finish'), events.join(','));
}

console.log('\n[4] 真实浏览器快照（不是假数据）');
{
  const binary = findBrowser();
  if (!binary) {
    record('本机无可用浏览器，跳过真实快照', true, 'skip');
  } else {
    const fixture = [
      '<html><body>',
      '<input id="name" placeholder="姓名">',
      '<input id="pwd" type="password" value="Teach@2026">',
      '<input id="captcha" name="验证码" value="8899">',
      '<button id="submit">提交报名</button>',
      '<div style="display:none"><button id="ghost">隐藏按钮</button></div>',
      '</body></html>',
    ].join('');
    const site = createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fixture);
    });
    await new Promise((r) => site.listen(0, '127.0.0.1', r));
    const url = 'http://127.0.0.1:' + site.address().port + '/enroll';
    const profile = mkdtempSync(join(tmpdir(), 'gui-snap-'));
    let browser;
    try {
      browser = await launchBrowser({ profileDir: profile, binary, timeoutMs: 20000 });
      const target = await openTarget(browser.port, url);
      const session = await connectCdp(target.wsUrl);
      const snap = await collectSnapshot(session, { generation: 1 });
      record('真实页面采集到按钮句柄', snap.entries.some((e) => e.name === '提交报名' && e.role === 'button'));
      record('隐藏按钮未进入快照', !snap.text.includes('隐藏按钮'), 'dropped=' + snap.droppedHidden);
      record('真实口令框的值没有泄露到文本里', !snap.text.includes('Teach@2026'));
      record('选择器可用（能定位到 #submit）', snap.entries.find((e) => e.name === '提交报名')?.selector.includes('button'));
      record('真实快照文本非空且是行格式', snap.text.split('\n').length >= 3 && /\[g1-e\d+\]/.test(snap.text));
      await closeTarget(browser.port, target.targetId);
      await browser.close();
    } catch (err) {
      record('真实浏览器快照执行', false, err instanceof Error ? err.message : String(err));
      if (browser) await browser.close().catch(() => {});
    } finally {
      site.close();
      try { if (existsSync(profile)) rmSync(profile, { recursive: true, force: true }); } catch { /* 浏览器可能仍占着 profile，留给系统临时目录清理 */ }
    }
  }
}

console.log('\n[5] 真浏览器端到端：看快照 → 决策 → 点击/键入 → 页面真的变了');
{
  const binary = findBrowser();
  if (!binary) {
    record('本机无可用浏览器，跳过端到端', true, 'skip');
  } else {
    const fixture = [
      '<html><body>',
      '<input id="name" placeholder="姓名">',
      '<input id="cls" placeholder="班级">',
      '<button id="save">保存草稿</button>',
      '<script>document.getElementById("save").addEventListener("click", () => {',
      '  document.title = "saved:" + document.getElementById("name").value + "/" + document.getElementById("cls").value;',
      '});</script>',
      '</body></html>',
    ].join('');
    const site = createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fixture);
    });
    await new Promise((r) => site.listen(0, '127.0.0.1', r));
    const url = 'http://127.0.0.1:' + site.address().port + '/enroll';
    const profile = mkdtempSync(join(tmpdir(), 'gui-e2e-'));
    let browser;
    try {
      browser = await launchBrowser({ profileDir: profile, binary, timeoutMs: 20000 });
      const target = await openTarget(browser.port, url);
      const session = await connectCdp(target.wsUrl);
      const driver = createCdpGuiDriver(session);

      // 决策器：从快照文本里按「语义标签」找句柄——这就是模型该干的事，这里用确定性规则代替模型
      const decide = async ({ observation, history }) => {
        const find = (kw) => {
          const line = observation.split('\n').find((l) => l.includes(kw));
          return line ? /\[(g\d+-e\d+)\]/.exec(line)?.[1] : undefined;
        };
        if (!history.some((h) => h.includes('姓名'))) {
          const uid = find('姓名');
          return uid ? { name: 'type', uid, text: '小林' } : { name: 'ask_human', reason: '找不到姓名输入框' };
        }
        if (!history.some((h) => h.includes('班级'))) {
          const uid = find('班级');
          return uid ? { name: 'type', uid, text: '软件2301' } : { name: 'ask_human', reason: '找不到班级输入框' };
        }
        if (!history.some((h) => h.includes('已点击'))) {
          const uid = find('保存草稿');
          return uid ? { name: 'click', uid } : { name: 'ask_human', reason: '找不到保存按钮' };
        }
        return { name: 'finish', reason: '三项都做完了' };
      };

      const outcome = await runGuiLoop({ goal: '填入姓名与班级并点击保存按钮', driver, decide });
      const title = await session.evalValue('document.title');
      const nameValue = await session.evalValue('document.getElementById("name").value');

      record('端到端跑完（未超预算、未卡住）', outcome.status === 'completed', outcome.status + ' steps=' + outcome.steps);
      record('键入真的写进了页面', nameValue === '小林', String(nameValue));
      record('点击真的触发了页面事件', String(title) === 'saved:小林/软件2301', String(title));
      record('历史可回放每一步', outcome.history.length === 4 && outcome.history.every((h) => h.startsWith('第 ')), outcome.history.join(' | ').slice(0, 80));

      const stale = await driver.act({ name: 'click', uid: 'g1-e3' });
      record('跨代句柄被拒（stale_handle）', stale.ok === false && stale.error === 'stale_handle', stale.error);

      await closeTarget(browser.port, target.targetId);
      await browser.close();
    } catch (err) {
      record('真浏览器端到端执行', false, err instanceof Error ? err.message : String(err));
      if (browser) await browser.close().catch(() => {});
    } finally {
      site.close();
      try { if (existsSync(profile)) rmSync(profile, { recursive: true, force: true }); } catch { /* 浏览器可能仍占着 profile，留给系统临时目录清理 */ }
    }
  }
}

const failed = checks.filter((c) => !c.ok);
console.log('\n结果：' + (checks.length - failed.length) + '/' + checks.length + ' 项通过');
if (failed.length) {
  for (const f of failed) console.log('  未通过：' + f.name);
  process.exit(1);
}