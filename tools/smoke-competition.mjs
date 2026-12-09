/**
 * 比赛链路冒烟（M4）：信息源登记 → 采集抽取 → 时间线 → 文件中心 → Agent 工具链。
 * 原则：只用测试自己提供的样例原文做断言，绝不把样例当成官方数据；采集失败必须如实报错。
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

/** 明确标注为测试样例的文本，避免与真实官方文件混淆 */
const FIXTURE = [
  '【冒烟测试样例文本，非任何官方文件】',
  '2026年3月2日 发布赛项规程与技术文件，并公布样题范围。',
  '2026年3月10日 至 2026年3月20日 期间开通网上报名，逾期不再受理。',
  '2026年4月8日 前提交报名表与盖章材料，逾期视为放弃。',
  '6月1日 报送材料清单到竞赛办公室。',
  '2026年5月16日 省赛正式比赛，比赛地点另行通知。',
  '2026年5月30日 成绩公示，公示期为 5 个工作日。',
  '报名联系人：王老师。',
].join('\n');

export async function competitionFlow(ctx) {
  const { record, json } = ctx;
  console.log('\n== 8. 比赛链路：源登记 → 采集 → 时间线 → 文件中心（M4） ==');

  const before = await json('/competition/sources');
  record('信息源接口可用', before.status === 200 && Array.isArray(before.body?.items), '已有 ' + (before.body?.items?.length ?? 0) + ' 个源');

  const badHttp = await json('/competition/sources', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '缺地址的源', kind: 'http' }),
  });
  record('http 源缺网址被拒绝', badHttp.status === 400, badHttp.body?.message ?? '');

  const badLocal = await json('/competition/sources', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '过短的源', kind: 'local', text: '太短' }),
  });
  record('local 源正文过短被拒绝', badLocal.status === 400, badLocal.body?.message ?? '');

  const added = await json('/competition/sources', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '测试源·样例原文（冒烟测试）', kind: 'local', text: FIXTURE }),
  });
  record('登记 local 源成功', added.status === 201 && Boolean(added.body?.source?.id), added.body?.source?.id ?? '');

  const unreachable = await json('/competition/sources', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '测试源·不可达域名（冒烟测试）', kind: 'http', url: 'https://no-such-host.invalid/notice' }),
  });
  record('登记不可达 http 源（用于验证失败可解释）', unreachable.status === 201);

  const collected = await json('/competition/collect', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ withFiles: true }),
  });
  record('采集执行完成且按源报告结果', collected.status === 200 && collected.body?.okSources >= 1,
    '成功 ' + collected.body?.okSources + ' / 失败 ' + collected.body?.failedSources + ' / 新增节点 ' + collected.body?.addedNodes);

  const failedRun = (collected.body?.runs ?? []).find((r) => r.sourceId === unreachable.body?.source?.id);
  record('不可达源标记为失败并给出原因（fail-soft，不影响其他源）',
    failedRun?.status === 'failed' && typeof failedRun?.error === 'string' && failedRun.error.length > 0 && failedRun.nodes === 0,
    failedRun?.error ?? '未记录失败');

  const timeline = await json('/competition/timeline');
  const nodes = timeline.body?.nodes ?? [];
  const fixtureNodes = nodes.filter((n) => n.sourceName.includes('样例原文'));
  const categories = new Set(fixtureNodes.map((n) => n.category));
  record('抽取到带证据的赛程节点', fixtureNodes.length >= 5 && fixtureNodes.every((n) => Boolean(n.evidence) && n.evidence.length > 5),
    fixtureNodes.length + ' 条：' + fixtureNodes.map((n) => n.category).join('/'));
  record('分类覆盖规程/报名/材料/比赛/公示',
    ['规程', '报名', '材料', '比赛', '公示'].every((c) => categories.has(c)), [...categories].join('/'));
  record('只写月日的节点被标为待确认（不补造年份）',
    timeline.body?.needsReview >= 1 && fixtureNodes.some((n) => n.date === null && n.category === '材料'),
    '待确认 ' + timeline.body?.needsReview + ' 条');
  record('无日期句子不被当成节点（联系人信息未混入时间线）',
    !fixtureNodes.some((n) => n.evidence.includes('报名联系人')), '节点数 ' + fixtureNodes.length);
  record('分组计数与节点一致',
    ['规程', '报名', '材料', '比赛', '公示'].every((c) => (timeline.body?.groups?.[c] ?? 0) === nodes.filter((n) => n.category === c).length),
    JSON.stringify(timeline.body?.groups ?? {}));

  const fileText = '# 冒烟测试样例文件\n\n本文件由测试生成，用于校验文件中心的保存、哈希与下载。\n';
  const uploaded = await json('/competition/files', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '测试样例文件.md', text: fileText }),
  });
  const expectHash = createHash('sha256').update(new TextEncoder().encode(fileText)).digest('hex');
  record('官方文件可保存并返回 SHA-256', uploaded.status === 201 && uploaded.body?.sha256 === expectHash,
    String(uploaded.body?.sha256 ?? '').slice(0, 12) + '…');

  const badFile = await json('/competition/files', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '../逃逸.md', text: fileText }),
  });
  record('文件名为路径穿越时被拒绝', badFile.status === 400, 'status=' + badFile.status);

  const files = await json('/competition/files');
  const listed = (files.body?.items ?? []).find((f) => f.name === '测试样例文件.md');
  record('文件清单包含刚保存的文件且哈希可核对', Boolean(listed) && listed.sha256 === expectHash,
    listed ? Math.round(listed.size / 1024) + ' KB' : '未列出');

  const raw = await ctx.authFetch('/competition/files/' + encodeURIComponent('测试样例文件.md') + '/raw');
  const body = raw.ok ? await raw.text() : '';
  record('文件可下载且内容与保存一致（文本类内联预览）',
    raw.ok && body === fileText && (raw.headers.get('content-disposition') ?? '').includes('inline'),
    'status=' + raw.status);

  const task = await json('/tasks', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: 'competition', prompt: '整理这次技能大赛的赛程时间线，标注每个节点的来源', role: 'teacher' }),
  });
  record('比赛意图路由到采集型模板', task.body?.intent === 'competition-digest', 'intent=' + task.body?.intent);

  const events = await ctx.readStream(task.body?.taskId);
  const tools = events.filter((e) => e.type === 'tool.start').map((e) => e.tool);
  record('Agent 工具链为 comp.sources → comp.collect → comp.timeline',
    ['comp.sources', 'comp.collect', 'comp.timeline'].every((t) => tools.includes(t)), tools.join(' → '));
  const done = events.find((e) => e.type === 'task.completed');
  const artifact = (done?.artifacts ?? []).find((a) => a.type === 'timeline');
  record('产出时间线产物', Boolean(artifact), artifact?.fileName ?? '');

  if (artifact?.fileName) {
    const abs = ctx.workspace + '/artifacts/' + artifact.fileName;
    const markdown = readFileSync(abs, 'utf8');
    record('时间线文稿含分组、来源与原文证据，并声明需人工校核',
      /二、报名与名额/.test(markdown) && /原文：/.test(markdown) && /样例原文/.test(markdown) && /未经人工确认/.test(markdown),
      markdown.split('\n').length + ' 行');
  }
}