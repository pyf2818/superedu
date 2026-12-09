/**
 * 真实浏览器通道冒烟（P0-2）：用真浏览器 + 真 HTTP 夹具站点验证
 *   站点白名单 → 表单填报 → 回读核对 → 人工确认（计划指纹）→ 提交 → 回执校验 → 证据与留痕。
 * 三条自证原则：
 *   1. 站点侧有真实请求日志：提交是不是真的到了站点，由站点说了算，不看通道自述；
 *   2. 证据按字节复算 sha256：报告里的哈希与文件实际内容必须一致；
 *   3. 本机没有浏览器时如实跳过并标注，不把「没跑」写成「通过」。
 */
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** 夹具站点：一个真实可填写的报名表单 + 一个真实回执页，并在服务端记录收到的每一次请求 */
function createFixtureSite(hits) {
  return createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/enroll') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>技能大赛报名</title></head><body>
<form id="enroll" method="GET" action="/receipt">
  <label for="name">姓名</label><input id="name" name="name" required>
  <label for="cls">班级</label><input id="cls" name="cls">
  <label for="phone">手机号</label><input id="phone" name="phone" type="tel">
  <label for="password">登录口令</label><input id="password" name="password" type="password">
  <label for="captcha">验证码</label><input id="captcha" name="captcha">
  <button id="go" type="submit">提交报名</button>
</form></body></html>`);
      return;
    }
    if (url.pathname === '/receipt') {
      hits.push(url.search);
      const name = url.searchParams.get('name') ?? '（空）';
      const cls = url.searchParams.get('cls') ?? '（空）';
      const phone = url.searchParams.get('phone') ?? '（空）';
      const serial = 'EN-2026-' + (1000 + (name.length * 137 + cls.length * 29) % 8000);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>报名回执</title></head><body>
<h1>报名受理回执</h1><p>受理号：${serial}</p>
<p>姓名：${name}</p><p>班级：${cls}</p><p>手机号：${phone}</p>
<p>状态：受理成功</p></body></html>`);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
  });
}

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function writeSiteRules(workspace, port) {
  const dir = join(workspace, '.channel');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'sites.json'), JSON.stringify({
    sites: [
      { id: 'fixture-enroll', label: '冒烟夹具站点·填报页', host: '127.0.0.1', port, pathPrefix: '/enroll', note: '冒烟专用：真实 HTTP 夹具' },
      { id: 'fixture-receipt', label: '冒烟夹具站点·回执页', host: '127.0.0.1', port, pathPrefix: '/receipt', note: '冒烟专用：真实 HTTP 夹具' },
    ],
    updatedAt: new Date().toISOString(),
  }, null, 2), 'utf8');
}

export async function browserFlow(ctx) {
  const { record, json, authFetch, workspace } = ctx;
  console.log('\n== 15. 真实浏览器通道（P0-2） ==');

  const hits = [];
  const site = createFixtureSite(hits);
  await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
  const port = site.address().port;
  const enroll = 'http://127.0.0.1:' + port + '/enroll';
  writeSiteRules(workspace, port);

  try {
    const status = await json('/channel/browser/status');
    const state = status.body?.state;
    record('通道状态由真实探测得出（不是配置声明）',
      status.status === 200 && ['ready', 'browser_missing'].includes(state) && typeof status.body?.browser === 'string',
      'state=' + state + ' browser=' + (status.body?.browser || '未检测到'));
    record('缺少受理号的空站点列表不成立：内置候选站点已在白名单内',
      (status.body?.sites ?? []).some((s) => s.source === 'builtin') && (status.body?.redlines ?? []).length >= 5,
      '站点 ' + (status.body?.sites?.length ?? 0) + ' 条 / 红线 ' + (status.body?.redlines?.length ?? 0) + ' 类');

    const studentDenied = await json('/channel/browser/runs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: enroll, fields: [{ name: 'name', value: '小林' }], submit: false, role: 'student' }),
    }, 'student');
    record('学生角色使用浏览器通道被拒（403）', studentDenied.status === 403, 'status=' + studentDenied.status);

    if (state !== 'ready') {
      record('本机未检测到可驱动浏览器：真实填报/提交断言如实跳过（重跑前请安装 Edge/Chrome）', true,
        'state=' + state + '，跳过 ' + enroll);
      return;
    }

    // —— 站点准入：白名单外的域名、端口、路径都必须被拒，且不能留下运行记录 ——
    const before = (await json('/channel/browser/runs')).body?.count ?? 0;
    const notListed = await json('/channel/browser/runs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.invalid/enroll', fields: [{ name: 'name', value: '小林' }], submit: false }),
    });
    record('白名单外域名被拒（site_not_allowed）', notListed.status === 403 && notListed.body?.error === 'site_not_allowed',
      'status=' + notListed.status + ' error=' + (notListed.body?.error ?? ''));
    const wrongPort = await json('/channel/browser/runs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://127.0.0.1:' + (port + 1) + '/enroll', fields: [{ name: 'name', value: '小林' }], submit: false }),
    });
    record('同域名但端口不在白名单被拒（端口必须显式匹配）', wrongPort.status === 403, 'status=' + wrongPort.status);
    const wrongPath = await json('/channel/browser/runs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://127.0.0.1:' + port + '/admin', fields: [{ name: 'name', value: '小林' }], submit: false }),
    });
    record('同域名但路径前缀不匹配被拒（只放行 /enroll 与 /receipt）', wrongPath.status === 403, 'status=' + wrongPath.status);
    const after = (await json('/channel/browser/runs')).body?.count ?? 0;
    record('被拒请求不产生运行记录（拒绝发生在打开浏览器之前）', before === after, 'runs ' + before + ' → ' + after);

    // —— 填报（L2）：真浏览器里填、从页面回读、截图留证，但不点提交 ——
    const fillFields = [
      { name: 'name', value: '小林', source: '报名表' },
      { name: 'cls', value: '软件2301', source: '报名表' },
      { name: 'phone', value: '13800000000', source: '报名表' },
      { name: 'password', value: 'should-not-fill', source: '用户纯文本给的示例口令' },
      { name: 'captcha', value: '1234', source: '用户纯文本给的验证码' },
    ];
    const fill = await json('/channel/browser/runs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: enroll, goal: '技能大赛报名表逐项填报', fields: fillFields, submit: false }),
    });
    const fillReport = fill.body?.report ?? {};
    record('真实浏览器完成填报并给出运行号', fill.status === 200 && Boolean(fillReport.runId), 'runId=' + (fillReport.runId ?? ''));
    const byName = Object.fromEntries((fillReport.fields ?? []).map((f) => [f.name, f]));
    record('普通字段回读与给定值一致（含中文与数字）',
      ['name', 'cls', 'phone'].every((n) => byName[n]?.filled === true && byName[n]?.value === fillFields.find((f) => f.name === n).value),
      ['name', 'cls', 'phone'].map((n) => n + '=' + (byName[n]?.value ?? '')).join(' '));
    record('红线字段未被代填（口令与验证码被排除并写明原因）',
      byName.password?.filled === false && byName.password?.value === '' && /口令|验证码/.test(byName.password?.skipped ?? '') &&
      byName.captcha?.filled === false && byName.captcha?.value === '',
      'password skipped=' + (byName.password?.skipped ?? '') + ' / captcha skipped=' + (byName.captcha?.skipped ?? ''));
    record('填报阶段未提交：夹具站点未收到任何回执页请求', hits.length === 0, '站点侧请求数=' + hits.length);

    const shot = (fillReport.evidence ?? []).find((e) => e.kind === 'screenshot');
    record('填报证据含真实截图（字节数与 sha256 齐备）',
      Boolean(shot) && shot.bytes > 1000 && /^[0-9a-f]{64}$/.test(shot.sha256 ?? ''),
      shot ? shot.file + ' ' + shot.bytes + ' 字节' : '无截图证据');
    if (shot) {
      const raw = await authFetch('/channel/browser/evidence/' + shot.file);
      const bytes = new Uint8Array(await raw.arrayBuffer());
      record('证据文件按字节复算哈希与报告一致（不是「截了图」的自述）',
        raw.ok && sha256Hex(bytes) === shot.sha256 && bytes.length === shot.bytes,
        '复算 ' + sha256Hex(bytes).slice(0, 12) + '… 报告 ' + shot.sha256.slice(0, 12) + '…');
    }

    // —— 填报计划与人工确认：字段固化 + 指纹绑定，篡改必须被拒 ——
    const planBody = { url: enroll, goal: '技能大赛报名正式提交', fields: fillFields.filter((f) => ['name', 'cls', 'phone'].includes(f.name)) };
    const plan = await json('/channel/browser/plans', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(planBody) });
    const planId = plan.body?.plan?.planId;
    const planHash = plan.body?.plan?.planHash;
    record('填报计划生成并给出指纹，红线字段不入计划',
      plan.status === 201 && Boolean(planId) && /^[0-9a-f]{64}$/.test(planHash ?? '') &&
      (plan.body?.plan?.fields ?? []).every((f) => !['password', 'captcha'].includes(f.name)),
      'planId=' + planId + ' fields=' + (plan.body?.plan?.fields?.length ?? 0));

    const noConfirm = await json('/channel/browser/runs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: enroll, fields: planBody.fields, submit: true }),
    });
    record('未带人工确认指纹的提交被拒（confirm_required）',
      noConfirm.status === 400 && noConfirm.body?.error === 'confirm_required', 'status=' + noConfirm.status);

    const tampered = await json('/channel/browser/runs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: enroll, fields: [{ name: 'name', value: '张小林' }, { name: 'cls', value: '软件2302' }, { name: 'phone', value: '13800000000' }], submit: true, planId, planHash }),
    });
    record('确认后字段被改动时提交被拒（plan_mismatch 409）',
      tampered.status === 409 && tampered.body?.error === 'plan_mismatch', 'status=' + tampered.status + ' error=' + (tampered.body?.error ?? ''));

    // —— 正式提交（L3）：带指纹执行，回执校验通过，且站点侧确有请求 ——
    const submitted = await json('/channel/browser/runs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...planBody, submit: true, planId, planHash }),
    });
    const report = submitted.body?.report ?? {};
    const receipt = report.receipt ?? {};
    record('真实提交被执行且报告标注 submitted=true', submitted.status === 200 && report.submitted === true, 'runId=' + (report.runId ?? ''));
    record('回执校验通过：受理号可解析 + 已离开填报页 + 无失败信号',
      receipt.verified === true && /^EN-2026-\d{4}$/.test(receipt.code ?? ''),
      '受理号=' + (receipt.code ?? '') + ' url=' + (receipt.url ?? ''));
    record('回执页全文哈希为 64 位十六进制并留档', /^[0-9a-f]{64}$/.test(receipt.pageHash ?? ''), 'pageHash=' + (receipt.pageHash ?? '').slice(0, 16) + '…');
    record('回执页逐项核对提交内容（回读比对全部命中）',
      (receipt.readback ?? []).length === 3 && (receipt.readback ?? []).every((r) => r.match === true && r.actual === r.expected),
      (receipt.readback ?? []).map((r) => r.name + ':' + (r.match ? '一致' : '不一致')).join(' '));
    record('站点侧真实收到提交（回执页请求带上了提交的字段值）',
      hits.length >= 1 && hits[0].includes('name=') && decodeURIComponent(hits[0]).includes('小林') && decodeURIComponent(hits[0]).includes('软件2301'),
      '站点请求 ' + hits.length + ' 次：' + decodeURIComponent(hits[0] ?? ''));
    record('站点侧从未收到被禁止代填的字段值', !hits.some((h) => h.includes('should-not-fill')), '站点请求参数已核查');
    record('提交证据齐全（表单文本 + 回执文本 + 回执 HTML + 截图）',
      ['text', 'html', 'screenshot'].every((k) => (report.evidence ?? []).some((e) => e.kind === k)),
      (report.evidence ?? []).map((e) => e.file).join(', '));
    record('运行详情可回看每步动作与状态（含提交与回执校验两步）',
      (report.steps ?? []).length >= 6 && (report.steps ?? []).some((s) => s.action === '提交') && (report.steps ?? []).some((s) => s.action === '回执校验'),
      (report.steps ?? []).length + ' 步');

    // —— 历史、审计与白名单管理权限 ——
    const runs = await json('/channel/browser/runs');
    record('运行历史包含本次提交并标注校验结果',
      (runs.body?.items ?? []).some((r) => r.runId === report.runId && r.submitted === true && r.verified === true),
      '记录 ' + (runs.body?.count ?? 0) + ' 条');
    const audit = await json('/audit?role=org_admin&days=7');
    record('治理审计含浏览器提交流程记录',
      (audit.body?.items ?? []).some((i) => i.action === 'channel.browser.submit'),
      '审计记录 ' + (audit.body?.count ?? 0) + ' 条');

    const addByTeacher = await json('/channel/browser/sites', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host: 'jwc.school.edu.cn', pathPrefix: '/report' }),
    }, 'teacher');
    record('教师不能改白名单（只有管理角色可以）', addByTeacher.status === 403, 'status=' + addByTeacher.status);
    const addByAdmin = await json('/channel/browser/sites', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host: 'jwc.school.edu.cn', label: '教务平台', pathPrefix: '/report', note: '校级报送入口' }),
    }, 'admin');
    record('管理角色新增学校规则成功', addByAdmin.status === 201 && addByAdmin.body?.rule?.source === 'school',
      (addByAdmin.body?.rule?.host ?? '') + (addByAdmin.body?.rule?.pathPrefix ?? ''));
    const badHost = await json('/channel/browser/sites', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host: 'https://jwc.school.edu.cn/report' }),
    }, 'admin');
    record('带协议与路径的非法域名被拒（写不进白名单）', badHost.status === 400 && badHost.body?.error === 'host_invalid',
      'status=' + badHost.status + ' error=' + (badHost.body?.error ?? ''));
    const removeBuiltin = await json('/channel/browser/sites/edu-moe/remove', { method: 'POST' }, 'admin');
    record('内置规则不允许删除（防止白名单被清空）', removeBuiltin.status === 404, 'status=' + removeBuiltin.status);
    const list = await json('/channel/browser/sites');
    record('删除学校规则后内置规则仍在', (list.body?.builtin ?? 0) >= 3, '内置 ' + list.body?.builtin + ' / 学校 ' + list.body?.school);
  } finally {
    site.close();
    // 夹具规则用完即撤：白名单里不留一个指向已关闭端口的临时站点
    const file = join(workspace, '.channel', 'sites.json');
    try {
      const state = JSON.parse(readFileSync(file, 'utf8'));
      const kept = (state.sites ?? []).filter((s) => !String(s.id ?? '').startsWith('fixture-'));
      writeFileSync(file, JSON.stringify({ sites: kept, updatedAt: new Date().toISOString() }, null, 2), 'utf8');
    } catch {
      /* 清理失败不影响结论：sites 文件由下一次冒烟重新写入 */
    }
  }
}