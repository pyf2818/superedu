/**
 * 学习报告「对话关注点分布」冒烟（M8 第二批）
 * 1) matchTopics 的匹配规则：归一化（全角/大小写/空白）、单字词条不参与、未归类与多标签计数
 * 2) readTutorActivity 只统计本人的助学对话（platform=study），窗口外的提问不进关注点
 * 3) buildStudentReport 把关注点如实并入报告；读不到文本时保持为空并在口径里说明
 * 日志造在系统临时目录里，不写工作区 .data，避免污染演示数据。
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { matchTopics, normalizeText } from '../services/api/src/study/topics.ts';
import { readTutorActivity } from '../services/api/src/study/activity.ts';
import { buildStudentReport } from '../services/api/src/practice/report.ts';

let pass = 0;
let fail = 0;

function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log('  ✅ ' + name + (detail ? '（' + detail + '）' : ''));
  } else {
    fail += 1;
    console.log('  ❌ ' + name + (detail ? '（' + detail + '）' : ''));
  }
}

const POINTS = ['栈与队列', 'SQL 注入', '索引优化', '图'];

function line(at, platform, userId, intent, prompt) {
  return JSON.stringify({ at, record: { taskId: 't-' + at, event: 'submitted', input: { platform, intent, prompt, user: { id: userId } } } }) + '\n';
}

function writeLog(root, rows) {
  mkdirSync(join(root, '.data'), { recursive: true });
  writeFileSync(join(root, '.data', 'tasks.jsonl'), rows.join(''), 'utf8');
}

console.log('\n== 1. 关注点匹配规则（纯函数） ==');
check('归一化：全角与大小写、空白对齐', normalizeText('ＳＱＬ　注入  SQL') === 'sql注入sql', normalizeText('ＳＱＬ　注入  SQL'));

const dist = matchTopics([
  { at: 1, text: 'tutor-qa 我不太懂 栈与队列 的区别' },
  { at: 2, text: 'sql 注入怎么防？顺便问下索引优化' },
  { at: 3, text: '这道题的图怎么画' },
  { at: 4, text: '今天天气不错' },
], POINTS);
check('统计的提问条数正确', dist.prompts === 4, 'prompts=' + dist.prompts);
check('命中 3 个知识点（单字词条「图」不参与）', dist.topics.length === 3,
  dist.topics.map((t) => t.point + ':' + t.count).join(','));
check('一条提问命中两个知识点时记 multiLabel', dist.multiLabel === 1, 'multiLabel=' + dist.multiLabel);
check('未命中的提问如实计入 unclassified', dist.unclassified === 2, 'unclassified=' + dist.unclassified);
check('读到文本时 textAvailable=true', dist.textAvailable === true);
check('按虚词拆出的核心词也能命中知识点（问「队列」对上「栈与队列」）',
  matchTopics([{ at: 9, text: '队列的判满条件是什么' }], POINTS).topics.some((t) => t.point === '栈与队列'),
  matchTopics([{ at: 9, text: '队列的判满条件是什么' }], POINTS).topics.map((t) => t.point).join(',') || '（空）');

console.log('\n== 2. 对话活动读取（本人 + 助学 + 时间窗口） ==');
const root = mkdtempSync(join(tmpdir(), 'superedu-topics-'));
const now = Date.now();
const DAY = 86400000;
writeLog(root, [
  line(now - 3600_000, 'study', 'u-me', 'tutor-qa', '索引优化为什么没走索引？'),
  line(now - 5400_000, 'study', 'u-me', 'tutor-qa', '索引优化应该怎么判断生效？'),
  line(now - 7200_000, 'study', 'u-me', 'tutor-qa', '这道题完全没思路'),
  line(now - 30 * DAY, 'study', 'u-me', 'tutor-qa', '栈与队列的区别是什么'),
  line(now - 3600_000, 'study', 'u-other', 'tutor-qa', '栈与队列的区别是什么'),
  line(now - 3600_000, 'office', 'u-me', 'office-table', '帮我把这张表按索引优化字段排序'),
  'not-json\n',
]);

const act = readTutorActivity(root, 'u-me', 14, POINTS, now);
check('提问总次数只算本人助学对话', act.questions === 4, 'questions=' + act.questions);
check('日志可读时 available=true', act.available === true);
check('知识点分布只统计窗口内的提问', act.topics.prompts === 3, 'prompts=' + act.topics.prompts);
check('窗口外提问不进知识点分布', !act.topics.topics.some((t) => t.point === '栈与队列'),
  act.topics.topics.map((t) => t.point).join(',') || '（空）');
check('窗口内命中知识点被计数', act.topics.topics.some((t) => t.point === '索引优化' && t.count === 2));
check('未命中提问计入 unclassified', act.topics.unclassified === 1, 'unclassified=' + act.topics.unclassified);
check('每日提问次数只覆盖窗口内日期（14 天）', act.days.reduce((s, d) => s + d.count, 0) === 3,
  'sum=' + act.days.reduce((s, d) => s + d.count, 0));

console.log('\n== 3. 无日志 / 无文本时的口径 ==');
const emptyRoot = mkdtempSync(join(tmpdir(), 'superedu-topics-empty-'));
const none = readTutorActivity(emptyRoot, 'u-me', 14, POINTS, now);
check('读不到日志时 available=false', none.available === false);
check('读不到日志时不编造知识点分布', none.topics.topics.length === 0 && none.topics.textAvailable === false);

const reportNone = buildStudentReport({
  state: { sets: [], questions: [], attempts: [], wrongs: [] },
  studentId: 'u-me',
  tutor: none,
  now,
});
check('报告的对话知识点分布保持为空', reportNone.tutor.topics.topics.length === 0);
check('报告口径写明未读到任务日志', reportNone.notes.some((n) => n.includes('未读到后端任务日志')),
  reportNone.notes.length + ' 条口径');
check('报告仍给出练习维度零值而不做估算',
  reportNone.practice.attempts === 0 && reportNone.practice.accuracy === null);

const emptyTextRoot = mkdtempSync(join(tmpdir(), 'superedu-topics-notext-'));
writeLog(emptyTextRoot, [line(now - 60_000, 'study', 'u-me', '', '')]);
const noText = readTutorActivity(emptyTextRoot, 'u-me', 14, POINTS, now);
check('有记录但没有提问文本时 textAvailable=false', noText.available === true && noText.topics.textAvailable === false);

const mismatchRoot = mkdtempSync(join(tmpdir(), 'superedu-topics-mismatch-'));
writeLog(mismatchRoot, [line(now - 60_000, 'study', 'u-me', 'tutor-qa', '我想问点别的学科的内容')]);
const mismatch = readTutorActivity(mismatchRoot, 'u-me', 14, POINTS, now);
const reportMismatch = buildStudentReport({
  state: { sets: [], questions: [], attempts: [], wrongs: [] },
  studentId: 'u-me',
  tutor: mismatch,
  now,
});
check('题库没有对应主题时如实为空并说明可在题库补题',
  reportMismatch.tutor.topics.topics.length === 0
  && reportMismatch.tutor.topics.unclassified === 1
  && reportMismatch.notes.some((n) => n.includes('题库里暂缺这些主题的题目')));

console.log('\n== 4. 报告里的知识点分布与口径说明 ==');
const report = buildStudentReport({
  state: { sets: [], questions: [], attempts: [], wrongs: [] },
  studentId: 'u-me',
  tutor: act,
  now,
});
check('报告的 tutor.topics 结构完整',
  report.tutor.topics.prompts === 3 && report.tutor.topics.topics.length === 1
  && typeof report.tutor.topics.unclassified === 'number'
  && typeof report.tutor.topics.multiLabel === 'number'
  && report.tutor.topics.textAvailable === true);
check('报告口径写明词典匹配而非模型推断', report.notes.some((n) => n.includes('不是模型推断')));
check('报告口径写明参与匹配的提问数与未归类数', report.notes.some((n) => n.includes('条未归类')));
check('报告的对话知识点分布含命中与未归类计数',
  report.tutor.topics.topics.length === 1 && report.tutor.topics.unclassified === 1
  && report.tutor.topics.multiLabel === 0);
check('口径文案与实现一致（不再提已废弃的短语抽取）', !report.notes.some((n) => n.includes('短语')));
check('报告口径写明多标签会让次数之和大于提问条数', report.notes.some((n) => n.includes('可能大于提问条数')));
check('对话次数仍是全量历史次数', report.tutor.questions === 4, 'questions=' + report.tutor.questions);

for (const dir of [root, emptyRoot, emptyTextRoot, mismatchRoot]) rmSync(dir, { recursive: true, force: true });

console.log('\n结果：通过 ' + pass + ' 项，失败 ' + fail + ' 项');
if (fail > 0) process.exitCode = 1;