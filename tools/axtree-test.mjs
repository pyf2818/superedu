/**
 * AXTree + Ref + 回执三重校验自测：用 CDP 语义树夹具驱动，不依赖真实浏览器。
 */
import { flattenAxTree, collectAxNodes } from '../agent-runtime/src/tools/browser/axtree.ts';
import { buildSnapshot, resolveUid } from '../agent-runtime/src/tools/browser/snapshot.ts';
import { createCdpGuiDriver } from '../agent-runtime/src/tools/gui/cdp-driver.ts';
import { verifyReceipt, changedUrl, changedText } from '../agent-runtime/src/tools/gui/receipt.ts';

let pass = 0;
let fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass += 1; console.log('  ✓ ' + name); }
  else { fail += 1; console.log('  ✗ ' + name + (extra ? '  → ' + extra : '')); }
}

const TREE = {
  nodes: [
    { nodeId: 'root', role: { value: 'RootWebArea' }, name: { value: '报名系统' }, childIds: ['h1', 'pwd', 'name', 'submit', 'hidden', 'ignored'] },
    { nodeId: 'h1', parentId: 'root', role: { value: 'heading' }, name: { value: '技能大赛报名' }, backendDOMNodeId: 11 },
    { nodeId: 'pwd', parentId: 'root', role: { value: 'textbox' }, name: { value: '密码 123456' }, properties: [{ name: 'type', value: { value: 'password' } }], backendDOMNodeId: 12 },
    { nodeId: 'name', parentId: 'root', role: { value: 'textbox' }, name: { value: '姓名' }, properties: [{ name: 'type', value: { value: 'text' } }], backendDOMNodeId: 13 },
    { nodeId: 'submit', parentId: 'root', role: { value: 'button' }, name: { value: '提交报名' }, backendDOMNodeId: 14 },
    { nodeId: 'hidden', parentId: 'root', role: { value: 'generic' }, name: { value: '隐藏区域' }, ignored: true },
    { nodeId: 'ignored', parentId: 'root', role: { value: 'text' }, name: { value: '页脚文字' }, ignored: true },
  ],
};

console.log('\n[1] AXTree 摊平');
const nodes = flattenAxTree(TREE);
ok('产出语义节点', nodes.length >= 4, String(nodes.length));
ok('忽略 ignored 节点', !nodes.some((n) => n.name === '隐藏区域' || n.name === '页脚文字'));
ok('保留真实 role', nodes.some((n) => n.role === 'button' && n.name === '提交报名'));
ok('带 backendNodeId 供 Ref 直接寻址', nodes.some((n) => n.backendNodeId === 14));
ok('AXTree 来源标注', nodes.every((n) => n.source === 'axtree'));
ok('密码值不进快照', nodes.some((n) => n.name.includes('密码') && !n.name.includes('123456')) && nodes.find((n) => n.name.includes('密码'))?.value === '[已隐藏]');
ok('非法树不抛异常', flattenAxTree(null).length === 0 && flattenAxTree({ nodes: 'bad' }).length === 0);

console.log('\n[2] Ref 快照与解析');
const snap = buildSnapshot(nodes, { generation: 3 });
ok('Ref 格式 gN-eM', /^g3-e\d+$/.test(snap.entries[0].uid), snap.entries[0].uid);
const submitRef = snap.entries.find((e) => e.name === '提交报名');
ok('提交按钮有 Ref', Boolean(submitRef));
ok('Ref 解析到 backendNodeId', resolveUid(snap, submitRef.uid).entry.backendNodeId === 14);
ok('跨代 Ref 判 stale', resolveUid(buildSnapshot(nodes, { generation: 4 }), submitRef.uid).error === 'stale_handle');
ok('未知 Ref 被拒', resolveUid(snap, 'g3-e99').error === 'unknown_handle');

console.log('\n[3] CDP 采集与降级');
const sent = [];
const session = {
  async evalValue(expr) {
    if (expr.includes('querySelectorAll')) return [
      { tag: 'button', role: 'button', name: '提交报名', selector: 'button.submit', visible: true },
    ];
    if (expr.includes('location.href')) return sent.includes('submitted') ? 'http://x/success' : 'http://x/form';
    if (expr.includes('innerText')) return sent.includes('submitted') ? '提交成功 编号 2026-001' : '姓名 班级 提交报名';
    if (expr.includes('readyState')) return 'complete';
    if (expr.includes('childElementCount')) return true;
    return true;
  },
  async send(method) {
    sent.push(method);
    if (method === 'Accessibility.getFullAXTree') return TREE;
    if (method === 'DOM.resolveNode') return { object: { objectId: 'obj-1' } };
    if (method === 'Runtime.callFunctionOn') { sent.push('submitted'); return { result: { value: { ok: true, text: '提交报名' } } }; }
    return {};
  },
};
const collected = await collectAxNodes({ send: session.send });
ok('采集到 AXTree 节点', collected.length >= 4 && collected[0].source === 'axtree');
const degraded = [];
const noAx = {
  evalValue: session.evalValue,
  send: async (m) => { degraded.push(m); if (m === 'Accessibility.getFullAXTree') throw new Error('不支持'); return {}; },
};
const driverFallback = createCdpGuiDriver(noAx, { startGeneration: 1 });
const obsFallback = await driverFallback.observe();
ok('AXTree 失败回退 DOM 快照', /来源:DOM/.test(obsFallback.text) && degraded.includes('Accessibility.getFullAXTree'));

console.log('\n[4] Ref 执行与回执');
const driver = createCdpGuiDriver(session, { startGeneration: 1, expectReceiptWords: ['编号'] });
const obs = await driver.observe();
ok('实际观察走 AXTree', /来源:AXTree/.test(obs.text) && driver.lastSource === 'axtree');
const submitEntry = buildSnapshot(flattenAxTree(TREE), { generation: 2 }).entries.find((e) => e.name === '提交报名');
ok('观察后 Ref 属于第 2 代', submitEntry.uid.startsWith('g2-'), submitEntry.uid);
const result = await driver.act({ name: 'submit', uid: submitEntry.uid });
ok('Ref 直接按 backendNodeId 执行', sent.includes('DOM.resolveNode') && sent.includes('Runtime.callFunctionOn'));
ok('提交成功且回执三重校验通过', result.ok === true && /回执/.test(result.digest) && driver.lastReceipt?.ok === true, JSON.stringify(result));
ok('回执记录 URL 与文本两重证据', driver.lastReceipt.checks.url === true && driver.lastReceipt.checks.text === true);
const noReceipt = verifyReceipt({ urlBefore: 'http://x/form', urlAfter: 'http://x/form', textBefore: '表单', textAfter: '表单', screenshot: 'shot.png' });
ok('仅截图不能证明提交', noReceipt.ok === false && noReceipt.code === 'receipt_incomplete');
ok('URL 变化被识别', changedUrl('http://x/form', 'http://x/ok') === true);
ok('成功文案被识别', changedText('表单', '提交成功') === true);
ok('噪声变化不算成功', changedText('abc123', 'abc124') === false);

console.log('\n结果：' + pass + ' 项通过，' + fail + ' 项失败');
process.exit(fail === 0 ? 0 : 1);
