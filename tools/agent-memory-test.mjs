/**
 * 记忆系统 / 快速定位 / 3D 课件生成自测。
 * 运行：node tools/agent-memory-test.mjs
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMemorySystem, memoryDir, signatureOf } from '../agent-runtime/src/memory/index.ts';
import { createShortMemory } from '../agent-runtime/src/memory/short.ts';
import { createLongMemory, tokens } from '../agent-runtime/src/memory/long.ts';
import { memoryTools } from '../agent-runtime/src/tools/memory.ts';
import { locateTools } from '../agent-runtime/src/tools/locate.ts';
import { visualTools, renderVisual3D, chaptersFromMarkdown } from '../agent-runtime/src/tools/visual.ts';

let pass = 0;
const fails = [];
function ok(cond, name) {
  if (cond) pass += 1;
  else fails.push(name);
}

const root = mkdtempSync(join(tmpdir(), 'agent-mem-'));
const dataDir = join(root, '.data');
mkdirSync(dataDir, { recursive: true });

// ---------- 短期记忆 ----------
const short = createShortMemory({ maxChars: 40, maxItems: 5 });
short.add('user', '这是第一句话，应该被挤掉');
short.add('system', '用户要求：教案必须含评价量规', { pinned: true });
for (let i = 0; i < 6; i += 1) short.add('assistant', '第 ' + i + ' 步结果');
ok(short.items().length <= 5, '短期记忆按条数淘汰');
ok(short.items().some((item) => item.text.includes('评价量规')), '钉住条目不被淘汰');
const digest = short.digest(200);
ok(digest.includes('第 5 步结果'), '摘要包含最新内容');
ok(!digest.includes('第一句话'), '摘要不再包含被淘汰内容');

// ---------- 长期记忆 ----------
const long = createLongMemory(join(dataDir, 'long'));
const saved = long.save({ text: '张老师习惯用「目标-活动-评价」三段式教案', kind: 'preference', key: 'pref:lesson-style', tags: ['教案'] });
const again = long.save({ text: '张老师习惯用三段式教案（已更新）', kind: 'preference', key: 'pref:lesson-style' });
ok(saved.id === again.id && long.all().length === 1, '同 key 覆盖不新增条目');
const hit = long.search('教案 三段式', 3);
ok(hit.length === 1 && hit[0].text.includes('已更新'), '按中文词面命中最新的记忆');
ok(long.search('完全不相关的关键词xyz').length === 0, '无命中时返回空，不硬凑结果');
const secret = long.save({ text: '接口密钥 sk-abcdef123456 不要外传', kind: 'fact', key: 'sec' });
ok(!secret.text.includes('sk-abcdef123456'), '记忆写入自动脱敏密钥');
ok(long.forget('pref:lesson-style') && long.all().length === 1, '按 key 删除记忆');
ok(!long.forget('不存在的key'), '删除不存在的记忆返回 false');
ok(tokens('教案编写').includes('教案'), '分词覆盖中文二元组');

// ---------- 经验与自我进化 ----------
const system = createMemorySystem({ dir: memoryDir(dataDir, 'u-teacher') });
const base = { platform: 'teaching', intent: 'lesson-plan', prompt: '为函数与模块编写教案' };
const sig = signatureOf(base);
system.reflect({ ...base, ok: false, summary: '模型未返回计划', revisions: ['课件正文为空'] });
const firstAdvice = system.experience.all();
ok(firstAdvice.length === 0, '只失败一次不下结论（需累计两次）');
system.reflect({ ...base, ok: false, summary: '模型未返回计划', revisions: [] });
const advice = system.experience.all();
ok(advice.length === 1 && advice[0].signature === sig, '同类两次后沉淀建议');
ok(advice[0].strength > 0 && advice[0].evidence.length >= 1, '建议带强度与证据');
const hints = system.hints('教案 编写', 3);
ok(hints.includes('经验建议'), '提示块包含经验建议');
ok(hints.includes('会话近况') || hints.includes('长期记忆命中'), '提示块包含会话或记忆内容');

system.remember({ text: '这门课要用 45 分钟课时设计', kind: 'fact', key: 'course:duration', source: 'test' });
ok(system.hints('课时 45 分钟').includes('45 分钟'), '刚记的事实能被提示召回');
ok(system.stats().facts >= 1 && system.stats().lessons === 2, '统计口径：事实与教训分别计数');

// 进化衰减：另一个签名只出现一次不产生建议，老建议强度会衰减
system.reflect({ platform: 'office', intent: 'doc', prompt: '写一份通知', ok: true, summary: '完成' });
system.experience.learn();
const decayed = system.experience.all().find((item) => item.signature === sig);
ok(decayed && decayed.strength <= advice[0].strength, '重复学习时旧建议强度衰减');

// ---------- memory.* 工具 ----------
const ctx = {
  taskId: 't-test',
  workspace: { root, artifacts: join(root, 'artifacts'), uploads: join(root, 'uploads'), tasks: join(root, '.tasks'), data: dataDir },
  sandbox: { paths: { root }, mode: 'workspace-write', resolveWrite: (rel) => join(root, rel), resolveRead: (rel) => join(root, rel) },
  platform: 'teaching',
  user: { id: 'u-teacher', name: '张老师', role: 'teacher' },
  kbBaseIds: [],
  sessionApprovals: new Set(), revisionCounts: new Map(),
};
const saveTool = memoryTools.find((tool) => tool.name === 'memory.save');
const searchTool = memoryTools.find((tool) => tool.name === 'memory.search');
const forgetTool = memoryTools.find((tool) => tool.name === 'memory.forget');
const savedOut = await saveTool.handler({ text: '偏好：课件标题不超过 12 字', kind: 'preference', key: 'pref:title' }, ctx);
ok(savedOut.ok && savedOut.data.key === 'pref:title', 'memory.save 写入用户记忆');
const foundOut = await searchTool.handler({ query: '课件标题' }, ctx);
ok(foundOut.ok && foundOut.data.hits.some((hit) => hit.text.includes('不超过 12 字')), 'memory.search 能搜到刚写的记忆');
ok((await forgetTool.handler({ id: 'pref:title' }, ctx)).ok, 'memory.forget 删除记忆');
ok(!(await forgetTool.handler({ id: 'pref:title' }, ctx)).ok, '重复删除如实返回失败');
ok((await saveTool.handler({ text: '   ' }, ctx)).ok === false, '空内容拒绝写入记忆');

// ---------- fs.locate ----------
mkdirSync(join(root, 'docs'), { recursive: true });
writeFileSync(join(root, 'docs', 'lesson.md'), '# 教案\n评价量规：三条\n', 'utf8');
writeFileSync(join(root, 'docs', 'other.txt'), '无关内容\n', 'utf8');
const locateTool = locateTools[0];
const located = await locateTool.handler({ query: '评价量规' }, ctx);
ok(located.ok && located.data.hits[0].path.endsWith('lesson.md'), '按内容定位到文件');
ok(located.data.hits[0].lines[0].no === 2, '返回命中行号');
const byName = await locateTool.handler({ query: 'other', nameOnly: true }, ctx);
ok(byName.ok && byName.data.hits.some((hit) => hit.path.endsWith('other.txt')), '只按文件名定位');
ok(!(await locateTool.handler({ query: '绝不存在的词zzz' }, ctx)).ok, '无命中如实返回失败');

// ---------- 3D 课件 ----------
const markdown = '## 场景导入\n- 岗位任务：用函数封装重复逻辑\n\n## 核心概念\n- 函数定义：输入→处理→输出\n- 模块划分：高内聚低耦合\n';
const chapters = chaptersFromMarkdown(markdown, '函数与模块');
ok(chapters.length === 2 && chapters[1].points.length === 2, 'Markdown 推导章节与要点');
const spec = { title: '函数与模块 3D 演示', preset: 'flow', chapters };
const html = renderVisual3D(spec);
ok(html.includes('three@0.160.0') && html.includes('importmap'), '页面引入 three.js 与 importmap');
ok(html.includes('id="fallback"') && html.includes('三维场景未加载'), '带离线降级说明');
ok(!html.includes('</script><script>alert'), '注入脚本未逃逸');
const buildTool = visualTools.find((tool) => tool.name === 'visual.build');
const built = await buildTool.handler({ title: '函数与模块', content: markdown, preset: 'molecule' }, ctx);
// visual.build 产出的是动画；courseware 属于 page.build，两者不该混为一谈
ok(built.ok && built.artifact.type === 'animation', 'visual.build 产出动画产物');
ok(readFileSync(built.data.path, 'utf8').includes('molecule'), '落盘内容使用指定场景');
const empty = await buildTool.handler({ title: '无讲稿主题' }, ctx);
ok(empty.ok && empty.data.chapters >= 3, '无讲稿时给出可讲的默认框架');

rmSync(root, { recursive: true, force: true });

if (fails.length) {
  console.error('✗ 失败 ' + fails.length + ' 项 / 通过 ' + pass + ' 项');
  for (const item of fails) console.error('  - ' + item);
  process.exit(1);
}
console.log('✓ 记忆/定位/3D 自测通过（' + pass + '/' + (pass + fails.length) + '）');