/**
 * 办公链路冒烟（M3）：表格汇总 → 回读重算核对 → 高风险动作人工确认 → 审计留痕。
 * 由 smoke-api.mjs 调用；这里只断言行为，不重复实现被测逻辑。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 办公链路（M3）：表格汇总 → 回读重算核对 → 高风险动作人工确认 */
export async function officeFlow(ctx) {
  console.log('\n== 7. 办公链路：表格汇总 + 回读核对 + 高风险确认（M3） ==');
  const list = await ctx.json('/inputs');
  const names = (list.body?.items ?? []).map((i) => i.name);
  ctx.record('数据文件目录可用且含示例表', list.status === 200 && names.includes('技能大赛报名表.csv'), names.join(', '));

  const escape = await ctx.json('/inputs/files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '../逃逸.csv', text: 'a,b\n1,2' }),
  });
  ctx.record('越界文件名被拒绝（不许写出工作区）', escape.status === 400, 'status=' + escape.status);

  const uploaded = await ctx.json('/inputs/files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '临时核对表.csv', text: '姓名,班级,得分\n甲,A班,10\n乙,A班,15\n丙,B班,20\n' }),
  });
  ctx.record('上传 CSV 并返回结构画像', uploaded.status === 201 && (uploaded.body?.header ?? []).length === 3 && uploaded.body?.rows === 3,
    'header=' + JSON.stringify(uploaded.body?.header ?? []) + ' rows=' + uploaded.body?.rows);

  const submitted = await ctx.json('/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      platform: 'office',
      prompt: '按班级汇总技能大赛报名表的总分，并核对这份表的数据能不能直接用',
      attachments: ['技能大赛报名表.csv'],
      role: 'teacher',
    }),
  });
  ctx.record('办公意图路由到表格模板（不再落到教案模板）', submitted.status === 202 && submitted.body?.intent === 'sheet',
    'intent=' + submitted.body?.intent);

  const events = await ctx.readStream(submitted.body?.taskId);
  const started = events.filter((e) => e.type === 'tool.start').map((e) => e.tool);
  ctx.record('执行链为 sheet.read → sheet.transform → sheet.verify',
    ['sheet.read', 'sheet.transform', 'sheet.verify'].every((t) => started.includes(t)), started.join(' → '));

  const verifyEnd = events.filter((e) => e.type === 'tool.end' && e.tool === 'sheet.verify').pop();
  ctx.record('回读重算核对通过', verifyEnd?.status === 'ok', verifyEnd?.resultDigest ?? '');

  const done = events.find((e) => e.type === 'task.completed');
  const sheetArtifact = (done?.artifacts ?? []).find((a) => a.type === 'sheet');
  ctx.record('汇总产物为表格类型', Boolean(sheetArtifact), sheetArtifact?.fileName ?? '');

  if (sheetArtifact) {
    const res = await ctx.authFetch('/artifacts/' + encodeURIComponent(sheetArtifact.fileName) + '/raw');
    const csv = res.ok ? await res.text() : '';
    const src = readFileSync(join(ctx.workspace, 'uploads', '技能大赛报名表.csv'), 'utf8');
    const rows = src.split('\n').map((l) => l.trim()).filter(Boolean).slice(1).map((l) => l.split(','));
    const expect = new Map();
    for (const r of rows) expect.set(r[1], (expect.get(r[1]) ?? 0) + Number(r[3] ?? 0));
    const actual = new Map();
    for (const line of csv.split('\n').map((l) => l.trim()).filter(Boolean).slice(1)) {
      const cells = line.split(',');
      actual.set(cells[0], Number(cells[1] ?? 0));
    }
    const same = expect.size === actual.size && [...expect].every(([k, v]) => actual.get(k) === v);
    ctx.record('测试侧独立重算与产物逐组一致（不听 agent 自述）', same,
      '产物=' + JSON.stringify([...actual]) + ' 独立重算=' + JSON.stringify([...expect]));
  }

  const risky = await ctx.json('/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      platform: 'office',
      prompt: '把技能大赛报名汇总表报送教务处，并生成一份报送通知',
      attachments: ['技能大赛报名表.csv'],
      role: 'teacher',
    }),
  });
  ctx.record('含「报送」的请求路由到外发模板', risky.body?.intent === 'outbound', 'intent=' + risky.body?.intent);

  const streamPromise = ctx.readStream(risky.body?.taskId);
  let asked = null;
  for (let i = 0; i < 80 && !asked; i += 1) {
    const snap = await ctx.json('/tasks/' + risky.body?.taskId);
    if (snap.body?.approval) asked = snap.body.approval;
    else if (snap.body?.status === 'completed' || snap.body?.status === 'failed') break;
    if (!asked) await new Promise((r) => setTimeout(r, 250));
  }
  ctx.record('L3 动作暂停并请求人工确认', Boolean(asked) && asked.level === 'L3' && asked.action === 'outbound.submit',
    asked ? asked.action + '/' + asked.level : '未收到确认请求');

  if (asked) {
    const decided = await ctx.json('/tasks/' + risky.body?.taskId + '/approvals/' + asked.approvalId, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    ctx.record('确认接口受理本次批准', decided.status === 200 && decided.body?.ok === true);
  }

  const events2 = await streamPromise;
  const gateIdx = events2.findIndex((e) => e.type === 'approval.required');
  const submitIdx = events2.findIndex((e) => e.type === 'tool.start' && e.tool === 'outbound.submit');
  ctx.record('确认发生在动作执行之前（顺序可验证）', gateIdx >= 0 && submitIdx > gateIdx,
    'approval.required@' + gateIdx + ' tool.start@' + submitIdx);

  const submitEnd = events2.filter((e) => e.type === 'tool.end' && e.tool === 'outbound.submit').pop();
  ctx.record('批准后仅登记审计、明确说明未外发', submitEnd?.status === 'ok' && /未实际外发/.test(submitEnd?.resultDigest ?? ''),
    submitEnd?.resultDigest ?? '');
  const audit = join(ctx.workspace, '.audit', 'outbound.jsonl');
  ctx.record('审计记录落盘（谁批准了什么可追溯）', existsSync(audit) && /pending_channel/.test(readFileSync(audit, 'utf8')),
    existsSync(audit) ? Math.round(statSyncSafe(audit) / 1) + ' 字节' : '文件不存在');

  const rejected = await ctx.json('/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      platform: 'office',
      prompt: '把实训成绩汇总表报送教务处',
      attachments: ['实训成绩汇总.csv'],
      role: 'teacher',
    }),
  });
  const rejectStream = ctx.readStream(rejected.body?.taskId);
  let asked2 = null;
  for (let i = 0; i < 80 && !asked2; i += 1) {
    const snap = await ctx.json('/tasks/' + rejected.body?.taskId);
    if (snap.body?.approval) asked2 = snap.body.approval;
    else if (snap.body?.status === 'completed' || snap.body?.status === 'failed') break;
    if (!asked2) await new Promise((r) => setTimeout(r, 250));
  }
  if (asked2) {
    await ctx.json('/tasks/' + rejected.body?.taskId + '/approvals/' + asked2.approvalId, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'reject' }),
    });
  }
  const events3 = await rejectStream;
  const rejectedEnd = events3.filter((e) => e.type === 'tool.end' && e.tool === 'outbound.submit').pop();
  ctx.record('拒绝后动作未执行且任务仍收尾',
    Boolean(asked2) && rejectedEnd?.status === 'error' && events3.some((e) => e.type === 'task.completed'),
    rejectedEnd?.resultDigest ?? '未触发确认');
}

function statSyncSafe(p) {
  try {
    return readFileSync(p, 'utf8').length;
  } catch {
    return 0;
  }
}
