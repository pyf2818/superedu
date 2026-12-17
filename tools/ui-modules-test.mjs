/**
 * 三模块前端能力测试（离线可跑）：
 * 1) 联网检索结果解析：只认真实链接、去重、官方域名置顶；
 * 2) 课件分页兜底：没有二级标题时也要出正文，不能产「暂无正文」的空课件；
 * 3) Markdown 渲染：表格/列表/标题进 HTML，尖括号被转义。
 */
import { parseSoResults, looksOfficial } from '../services/api/src/competition/search.ts';
import { renderCourseware } from '../agent-runtime/src/tools/page-template.ts';
import { renderMarkdown } from '../apps/teacher-web/src/shared/markdown.ts';
import { projectTranscript } from '../packages/ui/src/agent/transcript.ts';
import { groupFlows } from '../packages/ui/src/agent/thread-rows.ts';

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

// 4) Transcript 投影：轮次切分、并发计数、tokens 估算、flow 分组
const events = [
  { type: 'thinking.hint', stage: '检索' },
  { type: 'tool.start', tool: 'kb.search', argsPreview: '{"query":"人工智能"}', riskLevel: 'L1' },
  { type: 'tool.end', tool: 'kb.search', status: 'ok', resultDigest: '命中 6 条', latencyMs: 86 },
  { type: 'thinking.hint', stage: '汇总' },
  { type: 'tool.start', tool: 'fs.read', argsPreview: '{"path":"a.md"}', riskLevel: 'L1' },
  { type: 'tool.start', tool: 'fs.list', argsPreview: '{}', riskLevel: 'L1' },
  { type: 'tool.end', tool: 'fs.read', status: 'ok', resultDigest: '正文 100 字', latencyMs: 12 },
  { type: 'tool.end', tool: 'fs.list', status: 'ok', resultDigest: '3 个文件', latencyMs: 5 },
];
const projected = projectTranscript({
  prompt: '帮我整理要点', output: '## 三条要点\n1. x\n2. y\n3. z', events,
  plan: [], artifacts: [], citations: [], status: 'completed', busy: false,
});
const tools = projected.filter((r) => r.kind === 'tool');
ok('thinking.hint 切轮次：第一轮工具 round=1', tools[0]?.round === 1, String(tools[0]?.round));
ok('第二轮工具 round=2', tools[1]?.round === 2 && tools[2]?.round === 2, tools.slice(1).map((t) => t.round).join(','));
ok('第二轮两路并行 roundParallel=2', tools[1]?.roundParallel === 2 && tools[2]?.roundParallel === 2, tools.map((t) => t.roundParallel).join(','));
ok('第一轮单路 roundParallel=1', tools[0]?.roundParallel === 1, String(tools[0]?.roundParallel));
const assistant = projected.find((r) => r.kind === 'assistant');
ok('assistant 带 tokens 估算（字符折半）', (assistant?.tokens ?? 0) > 0, String(assistant?.tokens));
const flows = groupFlows(projected).filter((r) => r.kind === 'flow');
ok('连续工具收成一个 flow（轮次是 flow 内小节）', flows.length === 1, String(flows.length));
ok('flow 含全部 3 条工具', flows[0]?.tools?.length === 3, String(flows[0]?.tools?.length));
ok('flow 内按轮分两组', (flows[0] ? new Set(flows[0].tools.map((t) => t.round)).size : 0) === 2);

// 5) 引用证据：多批 citation 合并成一条、挂在最后，不在执行流里反复占版面
const citeEvents = [
  { type: 'thinking.hint', stage: '检索' },
  { type: 'tool.start', tool: 'kb.search', argsPreview: '{}', riskLevel: 'L1' },
  { type: 'tool.end', tool: 'kb.search', status: 'ok', resultDigest: '命中', latencyMs: 10 },
  { type: 'citation', sources: [{ docId: 'd1', docTitle: 'A', snippet: 's1' }, { docId: 'd2', docTitle: 'B', snippet: 's2' }] },
  { type: 'citation', sources: [{ docId: 'd1', docTitle: 'A', snippet: 's1' }, { docId: 'd3', docTitle: 'C', snippet: 's3' }] },
];
const cited = projectTranscript({
  prompt: '查一下', output: '结论正文', events: citeEvents,
  plan: [], artifacts: [], citations: [], status: 'completed', busy: false,
});
const citeRows = cited.filter((r) => r.kind === 'citation');
ok('多批引用合并成一条', citeRows.length === 1, String(citeRows.length));
ok('引用按 docId+片段去重', citeRows[0]?.sources?.length === 3, String(citeRows[0]?.sources?.length));
ok('引用挂在正文之后（最后一行）', cited[cited.length - 1]?.kind === 'citation', cited[cited.length - 1]?.kind);

// 5b) 证据按文档去重 + 多轮合并成一条
const docCites = projectTranscript({
  prompt: '查一下', output: '',
  events: [
    { type: 'citation', sources: [{ docId: 'd1', docTitle: 'A', snippet: '片段一' }] },
    { type: 'citation', sources: [{ docId: 'd1', docTitle: 'A', snippet: '片段二' }] },
  ],
  plan: [], artifacts: [], citations: [], status: 'completed', busy: false,
});
const docCiteRows = docCites.filter((r) => r.kind === 'citation');
ok('同文档不同片段只列一次', docCiteRows.length === 1 && docCiteRows[0].sources.length === 1, String(docCiteRows[0]?.sources.length));
const multi = projectTranscript({
  prompt: '', output: '',
  events: [], plan: [], artifacts: [], citations: [], status: 'completed', busy: false,
  turns: [
    { prompt: '第一问', output: '答一', events: [{ type: 'citation', sources: [{ docId: 'd1', docTitle: 'A', snippet: 's1' }] }] },
    { prompt: '第二问', output: '答二', events: [{ type: 'citation', sources: [{ docId: 'd1', docTitle: 'A', snippet: 's2' }, { docId: 'd2', docTitle: 'B', snippet: 's3' }] }] },
  ],
});
const multiCite = multi.filter((r) => r.kind === 'citation');
ok('多轮证据合并成末尾一条', multiCite.length === 1 && multiCite[0].sources.length === 2, multiCite.length + '/' + (multiCite[0]?.sources.length));
ok('多轮合并后的引用在最后', multi[multi.length - 1]?.kind === 'citation', multi[multi.length - 1]?.kind);

console.log('\n' + pass + '/' + (pass + fail) + ' 通过');
if (fail) process.exitCode = 1;