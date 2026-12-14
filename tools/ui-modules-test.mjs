/**
 * 三模块前端能力测试（离线可跑）：
 * 1) 联网检索结果解析：只认真实链接、去重、官方域名置顶；
 * 2) 课件分页兜底：没有二级标题时也要出正文，不能产「暂无正文」的空课件；
 * 3) Markdown 渲染：表格/列表/标题进 HTML，尖括号被转义。
 */
import { parseSoResults, looksOfficial } from '../services/api/src/competition/search.ts';
import { renderCourseware } from '../agent-runtime/src/tools/page-template.ts';
import { renderMarkdown } from '../apps/teacher-web/src/shared/markdown.ts';

let pass = 0;
let fail = 0;
function ok(name, cond, detail = '') {
  if (cond) { pass += 1; console.log('PASS ' + name); }
  else { fail += 1; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

// 1) 检索解析：一条官方 + 一条第三方 + 一条站内跳转（应被丢弃）
const FIXTURE = `
<li class="res-list res-list--rich"><h3 class="res-title"><a href="https://www.so.com/link?m=abc" data-mdurl="http://worldskillschina.mohrss.gov.cn/">世界技能大赛中国组委会官方网站</a></h3>
<p class="res-desc">第48届世界技能大赛计划于2026年9月22日至27日举办</p></li>
<li class="res-list"><h3 class="res-title"><a href="https://news.example.com/a" >某媒体报道：选拔启动</a></h3>
<p class="res-desc">近日，选拔赛在上海启动</p></li>
<li class="res-list"><h3 class="res-title"><a href="https://www.so.com/link?m=xyz">站内跳转结果</a></h3></li>`;

const hits = parseSoResults(FIXTURE);
ok('解析出 2 条结果（丢弃站内跳转）', hits.length === 2, 'len=' + hits.length);
ok('优先使用 data-mdurl 真实地址', hits[0]?.url.includes('mohrss.gov.cn'), hits[0]?.url);
ok('官方域名置顶', hits[0]?.official === true && hits[0]?.url.includes('gov.cn'));
ok('非官方结果保留但不置顶', hits[1]?.official === false);
ok('摘要去掉搜索高亮标签', !(hits[0]?.snippet ?? '').includes('<em'), hits[0]?.snippet);
ok('域名后缀判定', looksOfficial('a.gov.cn') && looksOfficial('b.edu.cn') && !looksOfficial('c.com'));

// 2) 课件兜底：正文没有二级标题时，按一级标题 / 段落分页
const noH2 = renderCourseware({
  title: '无二级标题的课件', content: '# 一、导入\n讲一个岗位场景。\n# 二、实训\n分组完成任务。',
  pages: 6, theme: 'auto', evidence: [],
});
ok('无二级标题也能分页', (noH2.match(/class="slide"/g) ?? []).length >= 2, 'slides=' + (noH2.match(/class="slide"/g) ?? []).length);
ok('不出现「暂无正文」', !noH2.includes('暂无正文'));

const plain = renderCourseware({
  title: '纯段落课件',
  content: Array.from({ length: 30 }, (_, i) => '第 ' + (i + 1) + ' 句课程内容。').join('\n'),
  pages: 6, theme: 'auto', evidence: [],
});
ok('纯段落按块分页', (plain.match(/class="slide"/g) ?? []).length >= 2, 'slides=' + (plain.match(/class="slide"/g) ?? []).length);
ok('纯段落课件有正文', plain.includes('第 1 句课程内容') && !plain.includes('暂无正文'));

// 3) Markdown 渲染
const md = renderMarkdown('## 标题\n\n- 第一项\n- **第二项**\n\n| 列 A | 列 B |\n| --- | --- |\n| 1 | 2 |\n\n<script>alert(1)</script>');
ok('二级标题渲染为 h2', md.includes('<h2>标题</h2>'));
ok('列表渲染为 li', md.includes('<li>第一项</li>') && md.includes('<strong>第二项</strong>'));
ok('表格渲染为 table', md.includes('<table>') && md.includes('<td>1</td>'));
ok('脚本标签被转义', md.includes('&lt;script&gt;') && !md.includes('<script>'));

console.log('\n' + pass + '/' + (pass + fail) + ' 通过');
if (fail) process.exitCode = 1;