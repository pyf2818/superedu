/**
 * 竞赛附件正文抽取自测：用真实 DOCX/PDF 内核造附件，验证日期/奖项逐字绑定原文、防编造。
 */
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildDocx } from '../agent-runtime/src/tools/office/docx.ts';
import { parseAttachment, extractAwards, nodesFromAttachment, normalizeForEvidence } from '../agent-runtime/src/tools/competition/attachment-text.ts';
import { extractNodes } from '../agent-runtime/src/tools/competition/extract.ts';

let pass = 0;
let fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass += 1; console.log('  ✓ ' + name); }
  else { fail += 1; console.log('  ✗ ' + name + (extra ? '  → ' + extra : '')); }
}

const root = mkdtempSync(join(tmpdir(), 'att-extract-test-'));
const source = { id: 'src-1', name: '教育厅通知', url: 'http://edu.example.com/notice' };
const BODY = [
  '# 2026年职业院校技能大赛报名通知',
  '',
  '2026年3月15日 发布竞赛规程，请各校组织学生报名。',
  '2026年4月20日 报名截止，名额有限。',
  '2026年5月10日 XX职业技术学院代表队 获 一等奖。',
  '2026年5月11日 YY技师学院代表队 获 二等奖。',
].join('\n');

console.log('\n[1] DOCX 正文解析');
const docx = buildDocx(BODY, { title: '报名通知' });
const parsed = parseAttachment('规程.docx', docx.bytes);
ok('解析成功', parsed.ok === true && parsed.format === 'docx', JSON.stringify({ ok: parsed.ok, error: parsed.error }));
ok('正文含奖项行', parsed.text.includes('一等奖') && parsed.text.includes('XX职业技术学院'), parsed.text.slice(0, 120));
ok('统计字符数', parsed.chars > 50, String(parsed.chars));

console.log('\n[2] 奖项逐字抽取');
const awards = extractAwards(parsed.text, source, '规程.docx');
ok('抽到两条奖项', awards.length >= 2, String(awards.length));
const first = awards.find((a) => a.awardText === '一等奖');
ok('一等奖对象正确', Boolean(first) && first.winner.includes('XX职业技术学院'), first?.winner ?? 'none');
ok('奖项带 ISO 日期', first?.date === '2026-05-10', first?.date ?? 'none');
ok('证据逐字来自正文', Boolean(first) && normalizeForEvidence(parsed.text).includes(first.evidence));
ok('奖项原文逐字出现', Boolean(first) && parsed.text.includes(first.awardText));
ok('confidence 有依据', awards.every((a) => a.confidence === 'high' || a.confidence === 'medium'));

console.log('\n[3] 防编造');
const noDate = extractAwards('张三 获 一等奖，特此表彰。', source, 'x.docx');
ok('没有日期的奖项不产出', noDate.length === 0, String(noDate.length));
const stat = source;
const nodes = nodesFromAttachment(parsed.text, stat, '规程.docx', extractNodes);
ok('正文节点抽到', nodes.length >= 2, String(nodes.length));
ok('每条节点日期逐字出现', nodes.every((n) => normalizeForEvidence(parsed.text).includes(n.dateText)));
ok('每条节点证据逐字出现', nodes.every((n) => normalizeForEvidence(parsed.text).includes(n.evidence)));
ok('节点来源标注附件', nodes.every((n) => n.sourceName.includes('附件')));
ok('附件节点置信度为 medium（待人工校核）', nodes.every((n) => n.confidence === 'medium'));

console.log('\n[4] 格式边界');
const txt = parseAttachment('list.txt', new TextEncoder().encode(BODY));
ok('纯文本可解析', txt.ok === true && txt.format === 'text');
const doc = parseAttachment('old.doc', new Uint8Array([1, 2, 3]));
ok('旧版 doc 如实拒绝', doc.ok === false && /人工转换/.test(doc.error ?? ''));
const unknown = parseAttachment('x.zip', new Uint8Array([1, 2, 3]));
ok('未知格式不假装成功', unknown.ok === false && unknown.format === 'unknown');
const fakePdf = parseAttachment('scan.pdf', new TextEncoder().encode('%PDF-1.4 not a real pdf'));
ok('假 PDF 不抛异常且如实报告', typeof fakePdf.ok === 'boolean' && !fakePdf.ok);

console.log('\n[5] 端到端文件写入');
const abs = join(root, 'att.docx');
writeFileSync(abs, docx.bytes);
const reparsed = parseAttachment('att.docx', new Uint8Array(readFileSync(abs)));
ok('落盘后再解析一致', reparsed.text.includes('一等奖'));

rmSync(root, { recursive: true, force: true });
console.log('\n结果：' + pass + ' 项通过，' + fail + ' 项失败');
process.exit(fail === 0 ? 0 : 1);
