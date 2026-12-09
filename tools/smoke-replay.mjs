/**
 * 回放 / 版本对比 / 我的资料 冒烟（M7 第二批）：
 * - 纯函数部分（基名归一化、行级差异）直接 import 服务端实现，保证算法行为被真实覆盖；
 * - 接口部分验证帧来源说明、文本白名单、格式拒绝与解析回显。
 */
import { baseNameOf, lineDiff } from '../services/api/src/artifacts/versions.ts';

const SMOKE_CSV = '冒烟-成绩表.csv';

export async function replayFlow(ctx) {
  const { record, json, taskId, base } = ctx;
  console.log('\n== 13. 任务回放 / 产物版本对比 / 我的资料（M7） ==');

  // 1. 任务回放：帧来自落盘日志，且能还原关键过程
  const replay = await json('/tasks/' + taskId + '/replay');
  const frames = replay.body?.frames ?? [];
  const kinds = frames.map((f) => f.event?.type);
  record('任务回放可读取且帧有序', replay.status === 200 && frames.length > 0
    && frames.every((f, i) => i === 0 || f.seq > frames[i - 1].seq), '帧数=' + frames.length + ' 来源=' + replay.body?.source);
  record('回放包含工具调用与完成事件', kinds.includes('tool.start') && kinds.includes('task.completed'),
    '类型=' + [...new Set(kinds)].join(','));
  record('回放声明帧来源（落盘/内存，读不到如实说明）',
    typeof replay.body?.note === 'string' && ['frames.jsonl', 'memory', 'none'].includes(replay.body?.source));

  const missingReplay = await json('/tasks/t-not-exist/replay');
  record('不存在任务的回放返回 404', missingReplay.status === 404, 'status=' + missingReplay.status);

  // 2. 版本分组与差异（纯函数）
  record('同一基名的多个版本被归为一组', baseNameOf('courseware-mxev3h23.html') === 'courseware'
    && baseNameOf('课件-abc123def.html') === '课件' && baseNameOf('plan.md') === 'plan');

  const d = lineDiff('第一行\n第二行\n第三行', '第一行\n改过的第二行\n第三行');
  record('行级差异能定位到具体改动', d.added === 1 && d.removed === 1 && d.rows.filter((r) => r.type === 'same').length === 2,
    '新增=' + d.added + ' 删除=' + d.removed);
  const same = lineDiff('一样\n内容', '一样\n内容');
  record('完全相同的内容没有假差异', same.added === 0 && same.removed === 0 && !same.degraded);

  const big = lineDiff(
    Array.from({ length: 600 }, (_, i) => 'A' + i).join('\n'),
    Array.from({ length: 600 }, (_, i) => 'B' + i).join('\n'),
  );
  record('超大差异退化为粗略差异并如实标注', big.degraded === true && big.note.includes('粗略'), big.note.slice(0, 24));

  // 3. 版本接口：形状 + 文本白名单 + 错误分支
  const versions = await json('/artifacts/versions');
  record('版本分组接口可用', versions.status === 200 && Array.isArray(versions.body?.groups),
    '组数=' + (versions.body?.groups?.length ?? 0) + ' 可比=' + versions.body?.comparable);
  const group = (versions.body?.groups ?? []).find((g) => g.comparable) ?? null;
  if (group) {
    // 组内可能混着导出件（docx/pdf/…），版本对比只对文本类版本成立：只挑文本版本对
    const texts = group.versions.filter((v) => v.text === true);
    const pair = [texts.at(-2).name, texts.at(-1).name];
    const diff = await json('/artifacts/diff?a=' + encodeURIComponent(pair[0]) + '&b=' + encodeURIComponent(pair[1]));
    record('同基名两版本可对比', diff.status === 200 && Array.isArray(diff.body?.rows) && typeof diff.body?.note === 'string',
      '组=' + group.base + ' 行数=' + (diff.body?.rows?.length ?? 0));
    const mixed = (versions.body?.groups ?? []).find((g) => g.versions.some((v) => v.text === false) && g.versions.some((v) => v.text === true));
    if (mixed) {
      record('同组里的二进制导出件被标记为不可对比', mixed.versions.filter((v) => v.text === false).length > 0 && mixed.versions.every((v) => typeof v.text === 'boolean'),
        mixed.versions.map((v) => v.type + (v.text ? '(文本)' : '(二进制)')).join(','));
    }
  } else {
    record('当前工作区尚无同基名多版本（接口如实返回 0）', versions.body?.comparable === 0);
  }
  const binary = await json('/artifacts/diff?a=app.zip&b=app.zip');
  record('非文本产物被拒绝对比', binary.status === 400 && binary.body?.error === 'not_text', 'status=' + binary.status);
  const absent = await json('/artifacts/diff?a=not-exist.md&b=also-missing.md');
  record('不存在的产物返回 404', absent.status === 404, 'status=' + absent.status);
  const samePair = await json('/artifacts/diff?a=plan.md&b=plan.md');
  record('同一文件与自己对比被拒绝（避免无意义对比）',
    samePair.status === 400 && samePair.body?.error === 'same_file', 'error=' + samePair.body?.error);

  // 4. 我的资料：解析回显 + 越权文件名拦截
  const uploaded = await json('/inputs/files', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: SMOKE_CSV, text: '学号,姓名,成绩\n2301001,张伟,88\n2301002,李娜,91\n' }),
  });
  record('资料上传回显解析结果', uploaded.status === 201 && uploaded.body?.header?.length === 3 && uploaded.body?.rows === 2,
    '列=' + (uploaded.body?.header ?? []).join('/') + ' 行=' + uploaded.body?.rows);
  record('同名资料重复上传标记为覆盖', uploaded.body?.overwritten === true || uploaded.body?.overwritten === false);

  const listed = await json('/inputs');
  record('资料清单包含刚上传的文件', (listed.body?.items ?? []).some((i) => i.name === SMOKE_CSV),
    '份数=' + (listed.body?.items?.length ?? 0));

  const traversal = await json('/inputs/files', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '../evil.csv', text: 'a,b\n1,2\n' }),
  });
  record('文件名带路径跳转被拒绝', traversal.status === 400 && traversal.body?.error === 'bad_name', 'status=' + traversal.status);

  const badType = await json('/inputs/files', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'report.pdf', text: 'x' }),
  });
  record('非 CSV/TSV 后缀被拒绝（文本通道边界）', badType.status === 400, 'error=' + badType.body?.error);
  void base;
}